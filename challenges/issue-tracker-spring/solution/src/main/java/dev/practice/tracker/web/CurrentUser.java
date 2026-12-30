package dev.practice.tracker.web;

import dev.practice.tracker.error.UnauthorizedException;
import dev.practice.tracker.model.User;
import dev.practice.tracker.repository.UserRepository;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

/**
 * Identifies the caller from the X-User-Id header. This stands in for real
 * authentication: every request must name a known user. Handlers receive the
 * user as the request attribute "user".
 */
@Component
class CurrentUser implements HandlerInterceptor {
    private final UserRepository users;

    CurrentUser(UserRepository users) {
        this.users = users;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        String raw = request.getHeader("X-User-Id");
        if (raw == null) {
            throw new UnauthorizedException("X-User-Id header is required");
        }
        request.setAttribute("user", findUser(raw));
        return true;
    }

    private User findUser(String raw) {
        try {
            return users.findById(Long.parseLong(raw)).orElseThrow(() -> new UnauthorizedException("Unknown user"));
        } catch (NumberFormatException e) {
            throw new UnauthorizedException("Unknown user");
        }
    }
}
