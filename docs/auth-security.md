# Phase 9.1: authentication and session hardening

The app retains the existing custom servlet-session authentication and BCrypt hashes.
No database schema change or additional Maven dependency is expected.

## Install

Replace AuthController.java. Add AuthRateLimiter.java and BrowserSecurityFilter.java in the same package.
Add AuthSecurityTest.java to backend/src/test/java/com/hangout/backend.

Append the following settings to backend/src/main/resources/application.properties. If any property
already exists, update that line instead. Never overwrite the current database configuration.

```properties
server.servlet.session.timeout=30m
server.servlet.session.tracking-modes=cookie
server.servlet.session.cookie.http-only=true
server.servlet.session.cookie.same-site=lax
server.servlet.session.cookie.secure=${HANGOUT_COOKIE_SECURE:false}
```

Secure=false is for the local HTTP environment only. Set HANGOUT_COOKIE_SECURE=true and require HTTPS in production.
The frontend/backend deployment should be same-site for SameSite=Lax cookies. Production CORS/origin configuration
will be centralized later; the current filter uses http://localhost:5173, just like the controllers.

## Behavior

- Successful login discards the prior session and sets the authenticated user on a newly created session.
- Logout and unauthenticated /auth/me do not create sessions.
- Login uses generic invalid-credentials responses and performs a dummy BCrypt comparison for well-formed unknown accounts.
- New registrations require at least 15 characters and at most 72 UTF-8 bytes (BCrypt constraint); existing short passwords can log in.
- Per-instance fixed-window rates: 40 login attempts per IP per 10 minutes, 10 per normalized email per 10 minutes, and 10 registration attempts per IP per hour.
  Successful login resets only the email bucket. A 429 response includes Retry-After.
- All state-changing requests must contain exactly one trusted Origin header. Missing/opaque/untrusted origins are rejected.
  Browser fetch supplies Origin; PowerShell/curl tests must include Origin: http://localhost:5173.
  An Origin header does not authenticate a caller. Existing session-based resource permission checks remain necessary.
  GET, HEAD and OPTIONS must not mutate application state.
- Additional no-store, nosniff, frame-denial, and referrer-policy response headers.

## Verification

Run from backend:
```powershell
.\mvnw.cmd "-Dtest=AuthSecurityTest" test
.\mvnw.cmd spring-boot:run
```

Use the application to test existing login/logout, a strong-password registration, an invalid login,
event creation, friend requests, expenses, settlements and gift contributions. A missing Origin on a
PowerShell POST should yield 403; a trusted Origin without an authenticated session should still
yield 401 for protected routes. Test 429 on a disposable account to avoid throttling your normal login.

## Deferred / limitations

- This is not a complete security audit. Per-instance rate limits reset on restart, and shared limits,
  trusted reverse proxies, and abuse controls need production configuration.
- Existing BCrypt hashes are retained for compatibility. Plan an algorithm migration to Argon2id
  and a secure password-reset workflow before wider release. Legacy passwords above 72 bytes
  will need resetting rather than silently truncating.
- Duplicate-registration errors still expose whether an email exists; a generic email-verification
  workflow and verified identity recovery will be designed separately.
- Application-level resource authorization is still distributed across controllers; Phase 9.2 audits it.
- No claim of full Spring/DB integration or deployment readiness until Maven tests and real browser
  integration checks pass on the local project.

References: OWASP Authentication, Session Management, Password Storage and CSRF Prevention cheat sheets;
Spring Boot servlet/session configuration documentation.
