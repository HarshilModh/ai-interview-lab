package dev.practice.board.service;

import dev.practice.board.error.UnauthorizedException;
import dev.practice.board.model.User;
import dev.practice.board.repository.UserRepository;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;

@Service
public class AuthService {
    private final UserRepository users;

    AuthService(UserRepository users) {
        this.users = users;
    }

    /** The user with this email and password. */
    public User signIn(JsonNode email, JsonNode password) {
        if (!email.isString() || !password.isString()) {
            throw wrongEmailOrPassword();
        }
        return users.findByEmailIgnoreCase(email.stringValue().strip())
            .filter(user ->
                Passwords.matches(password.stringValue(), user.getPasswordHash(), user.getPasswordSalt()))
            .orElseThrow(AuthService::wrongEmailOrPassword);
    }

    private static UnauthorizedException wrongEmailOrPassword() {
        return new UnauthorizedException("Wrong email or password");
    }
}
