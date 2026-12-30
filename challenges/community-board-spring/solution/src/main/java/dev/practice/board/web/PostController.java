package dev.practice.board.web;

import dev.practice.board.model.Post;
import dev.practice.board.model.Report;
import dev.practice.board.model.User;
import dev.practice.board.service.ModerationService;
import dev.practice.board.service.PostService;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/posts")
class PostController {
    private final PostService posts;
    private final ModerationService moderation;

    PostController(PostService posts, ModerationService moderation) {
        this.posts = posts;
        this.moderation = moderation;
    }

    @GetMapping
    Items<Post> list(@RequestAttribute User user) {
        return new Items<>(posts.listBoard(user));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    Post create(@RequestAttribute User user, @RequestBody JsonNode body) {
        return posts.createPost(user, body.path("body"));
    }

    @GetMapping("/{id}")
    Post get(@RequestAttribute User user, @PathVariable String id) {
        return posts.getPost(user, Ids.parse(id, "id"));
    }

    @PostMapping("/{id}/reports")
    @ResponseStatus(HttpStatus.CREATED)
    Report report(@RequestAttribute User user, @PathVariable String id, @RequestBody JsonNode body) {
        return moderation.report(user, Ids.parse(id, "id"), body.path("reason"));
    }

    @PostMapping("/{id}/unhide")
    Post unhide(@RequestAttribute User user, @PathVariable String id) {
        return moderation.unhide(user, Ids.parse(id, "id"));
    }
}
