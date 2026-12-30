package dev.practice.booking.web;

import dev.practice.booking.error.UnauthorizedException;
import dev.practice.booking.model.User;
import dev.practice.booking.repository.UserRepository;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.Optional;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

/**
 * The acting user is named in the X-User-Id header, a stand-in for real
 * authentication. Handlers receive the user as the request attribute "user".
 */
@Component
class CurrentUser implements HandlerInterceptor {
    private final UserRepository users;

    CurrentUser(UserRepository users) {
        this.users = users;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        User user = findUser(request.getHeader("X-User-Id"))
            .orElseThrow(() -> new UnauthorizedException("a known user is required in the X-User-Id header"));
        request.setAttribute("user", user);
        return true;
    }

    private Optional<User> findUser(String id) {
        try {
            return users.findById(Long.parseLong(id));
        } catch (NumberFormatException e) {
            return Optional.empty();
        }
    }
}
