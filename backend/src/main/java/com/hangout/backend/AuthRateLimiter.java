package com.hangout.backend;

import org.springframework.stereotype.Component;

import java.time.Clock;
import java.util.HashMap;
import java.util.Map;

/**
 * Bounded, single-process authentication limiter for the local MVP.
 * Replace with a shared limiter and trusted proxy configuration at deployment.
 */
@Component
public class AuthRateLimiter {

    private static final long TEN_MINUTES = 600_000L;
    private static final long ONE_HOUR = 3_600_000L;
    private static final int MAX_BUCKETS = 10_000;

    private final Clock clock;
    private final Map<String, Window> windows = new HashMap<>();
    private long nextCleanup;

    public AuthRateLimiter() {
        this(Clock.systemUTC());
    }

    // Clock injection makes the expiry behavior deterministic in unit tests.
    AuthRateLimiter(Clock clock) {
        this.clock = clock;
    }

    /**
     * Returns zero when the request may proceed, otherwise the number
     * of seconds before retrying. Counts attempts before password hashing.
     */
    public synchronized long login(String ip, String email) {
        long now = clock.millis();
        cleanExpired(now);
        long retry = consume("login-ip:" + ip, 40, TEN_MINUTES, now);
        if (retry > 0) return retry;
        // Do not allocate account buckets for malformed emails.
        if (email == null) return 0;
        return consume("login-email:" + email, 10, TEN_MINUTES, now);
    }

    public synchronized long register(String ip) {
        long now = clock.millis();
        cleanExpired(now);
        return consume("register-ip:" + ip, 10, ONE_HOUR, now);
    }

    public synchronized void loginSucceeded(String email) {
        // Never reset the IP bucket: a valid account must not bypass IP limits.
        windows.remove("login-email:" + email);
    }

    private long consume(String key, int maximum, long period, long now) {
        Window window = windows.get(key);

        if (window == null || now >= window.expiresAt) {
            // Bound attacker-controlled memory. Do not evict active buckets:
            // doing so would let key churn bypass the limits.
            if (window == null && windows.size() >= MAX_BUCKETS) {
                return 60;
            }
            window = new Window(now + period);
            windows.put(key, window);
        }

        if (window.count >= maximum) {
            return Math.max(1, (window.expiresAt - now + 999) / 1000);
        }

        window.count++;
        return 0;
    }

    private void cleanExpired(long now) {
        if (now < nextCleanup) return;
        windows.entrySet().removeIf(entry -> now >= entry.getValue().expiresAt);
        nextCleanup = now + 60_000L;
    }

    private static final class Window {
        private final long expiresAt;
        private int count;

        private Window(long expiresAt) {
            this.expiresAt = expiresAt;
        }
    }
}
