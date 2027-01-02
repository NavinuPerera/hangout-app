package com.hangout.backend;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class AuthSecurityTest {

    @Test
    void normalizesAndValidatesEmailAndPasswordBytes() {
        assertEquals("test@hangout.com", AuthController.normalizeEmail(" TEST@Hangout.COM "));
        assertNull(AuthController.normalizeEmail("no-at-sign"));
        assertNull(AuthController.normalizeEmail("a@b"));
        assertNull(AuthController.normalizeEmail("a\nb@example.com"));
        assertTrue(AuthController.validBcryptInput("a".repeat(72)));
        assertFalse(AuthController.validBcryptInput("a".repeat(73)));
        assertTrue(AuthController.validBcryptInput("é".repeat(36)));
        assertFalse(AuthController.validBcryptInput("é".repeat(37)));
        assertFalse(AuthController.validBcryptInput(null));
    }

    @Test
    void upholdsAccountAndIpThrottlesAndWindowExpiry() {
        AdjustableClock clock = new AdjustableClock();
        AuthRateLimiter limiter = new AuthRateLimiter(clock);

        for (int i = 0; i < 10; i++) {
            assertEquals(0, limiter.login("127.0.0.1", "test@hangout.com"));
        }
        assertEquals(600, limiter.login("127.0.0.2", "test@hangout.com"));
        assertEquals(0, limiter.login("127.0.0.2", "other@hangout.com"));

        for (int i = 0; i < 40; i++) {
            assertEquals(0, limiter.login("127.0.0.3", "account" + i + "@hangout.com"));
        }
        assertTrue(limiter.login("127.0.0.3", "different@hangout.com") > 0);
        clock.advanceSeconds(600);
        assertEquals(0, limiter.login("127.0.0.1", "test@hangout.com"));
        assertEquals(0, limiter.login("127.0.0.3", "different@hangout.com"));
    }

    @Test
    void successfulLoginDoesNotResetIpQuota() {
        AuthRateLimiter limiter = new AuthRateLimiter(new AdjustableClock());
        for (int i = 0; i < 40; i++) {
            assertEquals(0, limiter.login("127.0.0.1", "test@hangout.com"));
            limiter.loginSucceeded("test@hangout.com");
        }
        assertTrue(limiter.login("127.0.0.1", "test@hangout.com") > 0);
    }

    @Test
    void limitsRegistrationAttempts() {
        AdjustableClock clock = new AdjustableClock();
        AuthRateLimiter limiter = new AuthRateLimiter(clock);
        for (int i = 0; i < 10; i++) assertEquals(0, limiter.register("127.0.0.1"));
        assertEquals(3600, limiter.register("127.0.0.1"));
        clock.advanceSeconds(3600);
        assertEquals(0, limiter.register("127.0.0.1"));
    }

    @Test
    void permitsSafeRequestsAndExactTrustedOriginOnly() {
        assertTrue(BrowserSecurityFilter.allows("GET", List.of()));
        assertTrue(BrowserSecurityFilter.allows("OPTIONS", List.of("https://other.example")));
        assertTrue(BrowserSecurityFilter.allows("POST", List.of("http://localhost:5173")));
        assertFalse(BrowserSecurityFilter.allows("POST", List.of()));
        assertFalse(BrowserSecurityFilter.allows("POST", List.of("null")));
        assertFalse(BrowserSecurityFilter.allows("PUT", List.of("http://localhost:5173.evil.example")));
        assertFalse(BrowserSecurityFilter.allows("DELETE", List.of("http://localhost:5174")));
        assertFalse(BrowserSecurityFilter.allows("POST", List.of("http://localhost:5173", "https://other.example")));
    }

    @Test
    void rejectsUntrustedWriteBeforeControllerAndSetsHeaders() throws Exception {
        BrowserSecurityFilter filter = new BrowserSecurityFilter();
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/events");
        request.addHeader("Origin", "https://other.example");
        MockHttpServletResponse response = new MockHttpServletResponse();
        AtomicBoolean called = new AtomicBoolean();
        filter.doFilter(request, response, (req, res) -> called.set(true));
        assertFalse(called.get());
        assertEquals(403, response.getStatus());
        assertEquals("no-store", response.getHeader("Cache-Control"));
        assertEquals("nosniff", response.getHeader("X-Content-Type-Options"));

        request = new MockHttpServletRequest("POST", "/events");
        request.addHeader("Origin", "http://localhost:5173");
        response = new MockHttpServletResponse();
        filter.doFilter(request, response, (req, res) -> called.set(true));
        assertTrue(called.get());
    }

    @Test
    void loginReplacesOldSessionAndLogoutInvalidatesIt() {
        UserRepository users = mock(UserRepository.class);
        User user = new User();
        user.setId("user-1");
        user.setName("Test User");
        user.setEmail("test@hangout.com");
        // Existing short passwords must remain compatible.
        user.setPasswordHash(new BCryptPasswordEncoder().encode("old-pass"));
        when(users.findByEmail("test@hangout.com")).thenReturn(Optional.of(user));
        when(users.findById("user-1")).thenReturn(Optional.of(user));
        AuthController controller = new AuthController(users, new AuthRateLimiter());
        MockHttpServletRequest request = new MockHttpServletRequest();
        MockHttpSession oldSession = (MockHttpSession) request.getSession(true);
        String oldId = oldSession.getId();
        oldSession.setAttribute("userId", "previous-user");
        oldSession.setAttribute("oldAttribute", "should-not-survive");

        LoginRequest login = new LoginRequest();
        login.setEmail("TEST@HANGOUT.COM");
        login.setPassword("old-pass");

        var response = controller.login(login, request);
        assertEquals(200, response.getStatusCode().value());
        assertTrue(oldSession.isInvalid());
        assertNotEquals(oldId, request.getSession(false).getId());
        assertEquals("user-1", request.getSession(false).getAttribute("userId"));
        assertNull(request.getSession(false).getAttribute("oldAttribute"));
        assertFalse(((Map<?, ?>) response.getBody()).containsKey("passwordHash"));
        assertEquals(200, controller.getCurrentUser(request).getStatusCode().value());

        MockHttpSession active = (MockHttpSession) request.getSession(false);
        assertEquals(200, controller.logout(request).getStatusCode().value());
        assertTrue(active.isInvalid());
        assertEquals(401, controller.getCurrentUser(request).getStatusCode().value());
        assertNull(request.getSession(false));
    }

    @Test
    void wrongPasswordAndUnknownUserReturnSameResponse() {
        UserRepository users = mock(UserRepository.class);
        User user = new User();
        user.setPasswordHash(new BCryptPasswordEncoder().encode("valid-old-password"));
        when(users.findByEmail("known@hangout.com")).thenReturn(Optional.of(user));
        when(users.findByEmail("unknown@hangout.com")).thenReturn(Optional.empty());
        AuthController controller = new AuthController(users, new AuthRateLimiter());

        LoginRequest login = new LoginRequest();
        login.setPassword("wrong-password");
        login.setEmail("known@hangout.com");
        var known = controller.login(login, new MockHttpServletRequest());
        login.setEmail("unknown@hangout.com");
        var unknown = controller.login(login, new MockHttpServletRequest());

        assertEquals(401, known.getStatusCode().value());
        assertEquals(known.getStatusCode(), unknown.getStatusCode());
        assertEquals(known.getBody(), unknown.getBody());
    }

    @Test
    void registrationRejectsShortNewPasswordsAndStoresHashOnly() {
        UserRepository users = mock(UserRepository.class);
        when(users.saveAndFlush(any(User.class))).thenAnswer(invocation -> invocation.getArgument(0));
        AuthController controller = new AuthController(users, new AuthRateLimiter());

        RegisterRequest register = new RegisterRequest();
        register.setName("Test User");
        register.setEmail(" TEST@Hangout.COM ");
        register.setPassword("too-short");
        assertEquals(400, controller.register(register, new MockHttpServletRequest()).getStatusCode().value());
        verify(users, never()).saveAndFlush(any(User.class));

        register.setPassword("a long test password");
        var response = controller.register(register, new MockHttpServletRequest());
        assertEquals(201, response.getStatusCode().value());
        verify(users).saveAndFlush(argThat(user ->
                user.getEmail().equals("test@hangout.com")
                        && !user.getPasswordHash().equals(register.getPassword())
                        && new BCryptPasswordEncoder().matches(register.getPassword(), user.getPasswordHash())));
        assertFalse(((Map<?, ?>) response.getBody()).containsKey("passwordHash"));
    }

    private static final class AdjustableClock extends Clock {
        private Instant time = Instant.parse("2027-01-01T00:00:00Z");
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return Clock.fixed(time, zone); }
        @Override public Instant instant() { return time; }
        void advanceSeconds(long seconds) { time = time.plusSeconds(seconds); }
    }
}
