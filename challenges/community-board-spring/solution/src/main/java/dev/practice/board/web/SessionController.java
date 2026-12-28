package dev.practice.board.web;

import dev.practice.board.model.Role;
import dev.practice.board.model.User;
import dev.practice.board.service.AuthService;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/sessions")
class SessionController {
    record Session(Long userId, String name, Role role) {}

    private final AuthService auth;

    SessionController(AuthService auth) {
        this.auth = auth;
    }

    @PostMapping
    Session signIn(@RequestBody JsonNode body) {
        User user = auth.signIn(body.path("email"), body.path("password"));
        return new Session(user.getId(), user.getName(), user.getRole());
    }
}
