package com.hangout.backend;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

@RestController
@RequestMapping("/auth")
@CrossOrigin(origins = BrowserSecurityFilter.TRUSTED_ORIGIN, allowCredentials = "true")
public class AuthController {

    private static final int MIN_NEW_PASSWORD_LENGTH = 15;
    private static final int MAX_BCRYPT_BYTES = 72;
    private static final Pattern EMAIL_PATTERN =
            Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");

    private final UserRepository userRepository;
    private final AuthRateLimiter rateLimiter;
    private final BCryptPasswordEncoder passwordEncoder;
    private final String dummyPasswordHash;

    public AuthController(UserRepository userRepository, AuthRateLimiter rateLimiter) {
        this.userRepository = userRepository;
        this.rateLimiter = rateLimiter;
        this.passwordEncoder = new BCryptPasswordEncoder();

        // Unknown users take a BCrypt comparison too. This reduces the
        // timing difference between unknown email and incorrect password.
        this.dummyPasswordHash = passwordEncoder.encode(UUID.randomUUID().toString());
    }

    // REGISTER
    @PostMapping("/register")
    public ResponseEntity<?> register(@RequestBody(required = false) RegisterRequest request,
                                      HttpServletRequest httpRequest) {

        // Use the actual connection address rather than trusting an arbitrary
        // X-Forwarded-For header. Configure trusted proxies during deployment.
        long wait = rateLimiter.register(httpRequest.getRemoteAddr());
        if (wait > 0) return tooManyAttempts(wait);

        if (request == null) return badRequest("Name, email and password are required");

        String name = request.getName() == null ? "" : request.getName().trim();
        String email = normalizeEmail(request.getEmail());
        String password = request.getPassword();

        if (name.isBlank() || name.length() > 100 || name.chars().anyMatch(Character::isISOControl)) {
            return badRequest("Enter a name of 1–100 characters");
        }

        if (email == null) {
            return badRequest("Enter a valid email address");
        }

        // Minimum length applies only to NEW registrations. Existing short
        // passwords can still log in. Check bytes, not just characters,
        // because BCrypt has a 72-byte limit.
        if (!validBcryptInput(password)
                || password.codePointCount(0, password.length()) < MIN_NEW_PASSWORD_LENGTH) {
            return badRequest("Use at least 15 characters and no more than 72 UTF-8 bytes");
        }

        if (userRepository.existsByEmail(email)) {
            return duplicateEmail();
        }

        User user = new User();
        user.setName(name);
        user.setEmail(email);
        user.setPasswordHash(passwordEncoder.encode(password));
        user.prepareNewUser();

        try {
            User savedUser = userRepository.saveAndFlush(user);
            return ResponseEntity.status(HttpStatus.CREATED).body(publicUser(savedUser));
        } catch (DataIntegrityViolationException exception) {
            // The database unique constraint is the final protection
            // when two registration requests arrive at the same time.
            if (userRepository.existsByEmail(email)) return duplicateEmail();
            throw exception;
        }
    }

    // LOGIN
    @PostMapping("/login")
    public ResponseEntity<?> login(@RequestBody(required = false) LoginRequest request,
                                   HttpServletRequest httpRequest) {

        String email = normalizeEmail(request == null ? null : request.getEmail());
        String password = request == null ? null : request.getPassword();

        long wait = rateLimiter.login(httpRequest.getRemoteAddr(), email);
        if (wait > 0) return tooManyAttempts(wait);

        if (email == null || !validBcryptInput(password)) {
            return invalidCredentials();
        }

        User user = userRepository.findByEmail(email).orElse(null);
        String hash = user == null ? dummyPasswordHash : user.getPasswordHash();

        boolean matches = passwordEncoder.matches(password, hash);
        if (user == null || !matches) {
            return invalidCredentials();
        }

        // Session fixation protection: discard the old anonymous or
        // authenticated session, then issue a new authenticated session.
        HttpSession previous = httpRequest.getSession(false);
        if (previous != null) previous.invalidate();

        HttpSession session = httpRequest.getSession(true);
        session.setAttribute("userId", user.getId());

        rateLimiter.loginSucceeded(email);

        return ResponseEntity.ok(publicUser(user));
    }

    // CURRENT USER
    @GetMapping("/me")
    public ResponseEntity<?> getCurrentUser(HttpServletRequest httpRequest) {

        HttpSession session = httpRequest.getSession(false);
        if (session == null) return notLoggedIn();

        String userId = (String) session.getAttribute("userId");
        if (userId == null) return notLoggedIn();

        User user = userRepository.findById(userId).orElse(null);
        if (user == null) {
            session.invalidate();
            return notLoggedIn();
        }

        return ResponseEntity.ok(publicUser(user));
    }

    // LOGOUT
    @PostMapping("/logout")
    public ResponseEntity<?> logout(HttpServletRequest httpRequest) {

        HttpSession session = httpRequest.getSession(false);
        if (session != null) session.invalidate();

        // Logout is idempotent, and never creates an anonymous session.
        return ResponseEntity.ok(Map.of("message", "Logged out successfully"));
    }

    // VALIDATION AND RESPONSES

    static String normalizeEmail(String value) {
        if (value == null || value.length() > 512) return null;
        String email = value.trim().toLowerCase(Locale.ROOT);
        if (email.length() > 254 || email.chars().anyMatch(Character::isISOControl)
                || !EMAIL_PATTERN.matcher(email).matches()) return null;
        return email;
    }

    static boolean validBcryptInput(String password) {
        return password != null && !password.isBlank()
                && password.length() <= MAX_BCRYPT_BYTES
                && password.getBytes(StandardCharsets.UTF_8).length <= MAX_BCRYPT_BYTES;
    }

    private Map<String, Object> publicUser(User user) {
        Map<String, Object> response = new HashMap<>();
        response.put("id", user.getId());
        response.put("name", user.getName());
        response.put("email", user.getEmail());
        response.put("createdAt", user.getCreatedAt());
        return response;
    }

    private ResponseEntity<?> badRequest(String message) {
        return ResponseEntity.badRequest().body(Map.of("error", message));
    }

    private ResponseEntity<?> duplicateEmail() {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(Map.of("error", "An account with this email already exists"));
    }

    private ResponseEntity<?> invalidCredentials() {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(Map.of("error", "Invalid email or password"));
    }

    private ResponseEntity<?> notLoggedIn() {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(Map.of("error", "Not logged in"));
    }

    private ResponseEntity<?> tooManyAttempts(long seconds) {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .header("Retry-After", Long.toString(seconds))
                .body(Map.of("error", "Too many attempts. Try again later.",
                             "retryAfterSeconds", seconds));
    }
}
