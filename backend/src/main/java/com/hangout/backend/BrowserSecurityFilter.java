package com.hangout.backend;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;
import java.util.Collections;
import java.util.Set;

/**
 * Cookie-authenticated API: only the trusted browser origin may make
 * state-changing requests. CORS is still handled by existing controllers.
 */
@Component
public class BrowserSecurityFilter extends OncePerRequestFilter {

    // As with the existing controllers, this is the development UI origin.
    // Centralize origin configuration before production deployment.
    static final String TRUSTED_ORIGIN = "http://localhost:5173";
    private static final Set<String> SAFE_METHODS = Set.of("GET", "HEAD", "OPTIONS");

    static boolean allows(String method, List<String> origins) {
        return SAFE_METHODS.contains(method)
                || (origins.size() == 1 && TRUSTED_ORIGIN.equals(origins.getFirst()));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain chain)
            throws ServletException, IOException {

        // These endpoints return personal information and financial records.
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("X-Frame-Options", "DENY");
        response.setHeader("Referrer-Policy", "no-referrer");

        List<String> origins = Collections.list(request.getHeaders("Origin"));

        if (!allows(request.getMethod(), origins)) {
            // Reject missing, opaque, multiple, or untrusted origins.
            // The browser will supply Origin on requests from the React UI.
            response.setStatus(HttpServletResponse.SC_FORBIDDEN);
            response.setContentType("application/json;charset=UTF-8");
            response.getWriter().write("{\"error\":\"Request origin is not allowed.\"}");
            return;
        }

        chain.doFilter(request, response);
    }
}
