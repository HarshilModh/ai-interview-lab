package dev.practice.board.service;

import dev.practice.board.error.BadRequestException;
import dev.practice.board.error.NotFoundException;
import dev.practice.board.model.Post;
import dev.practice.board.model.User;
import dev.practice.board.repository.PostRepository;
import java.time.Clock;
import java.util.List;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

@Service
public class PostService {
    private static final Sort BOARD_ORDER = Sort.by("id").descending();

    private final PostRepository posts;
    private final Clock clock;

    PostService(PostRepository posts, Clock clock) {
        this.posts = posts;
        this.clock = clock;
    }

    /** The board: moderators also see hidden posts. */
    public List<Post> listBoard(User user) {
        return user.isModerator() ? posts.findAll(BOARD_ORDER) : posts.findByHiddenFalse(BOARD_ORDER);
    }

    @Transactional
    public Post createPost(User user, JsonNode body) {
        if (!body.isString() || body.stringValue().isBlank()) {
            throw new BadRequestException("body is required");
        }
        return posts.save(new Post(user.getId(), body.stringValue().strip(), clock.instant()));
    }

    /** A post as the user may see it: a hidden post only exists for moderators. */
    public Post getPost(User user, long postId) {
        return posts.findById(postId)
            .filter(post -> !post.isHidden() || user.isModerator())
            .orElseThrow(() -> new NotFoundException("Post not found"));
    }
}
