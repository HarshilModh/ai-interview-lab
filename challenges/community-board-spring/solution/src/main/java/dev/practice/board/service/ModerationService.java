package dev.practice.board.service;

import dev.practice.board.error.BadRequestException;
import dev.practice.board.error.ForbiddenException;
import dev.practice.board.error.NotFoundException;
import dev.practice.board.model.Post;
import dev.practice.board.model.Report;
import dev.practice.board.model.User;
import dev.practice.board.repository.PostRepository;
import dev.practice.board.repository.ReportRepository;
import java.time.Clock;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

@Service
public class ModerationService {
    /** A post is hidden once this many different people have reported it. */
    private static final int REPORTS_TO_HIDE = 3;

    private final PostRepository posts;
    private final ReportRepository reports;
    private final Clock clock;

    ModerationService(PostRepository posts, ReportRepository reports, Clock clock) {
        this.posts = posts;
        this.reports = reports;
        this.clock = clock;
    }

    @Transactional
    public Report report(User user, long postId, JsonNode reason) {
        Post post = requirePost(postId);
        if (post.getAuthorId().equals(user.getId())) {
            throw new BadRequestException("You cannot report your own post");
        }
        if (!reason.isString() || reason.stringValue().isBlank()) {
            throw new BadRequestException("reason is required");
        }

        Report report =
            reports.save(new Report(postId, user.getId(), reason.stringValue().strip(), clock.instant()));
        if (reports.countReporters(postId) >= REPORTS_TO_HIDE) {
            post.setHidden(true);
        }
        return report;
    }

    /** Moderators can put a hidden post back; its reports are cleared. */
    @Transactional
    public Post unhide(User user, long postId) {
        if (!user.isModerator()) {
            throw new ForbiddenException("Only moderators can unhide posts");
        }
        Post post = requirePost(postId);
        post.setHidden(false);
        reports.clear(postId);
        return post;
    }

    private Post requirePost(long postId) {
        return posts.findById(postId).orElseThrow(() -> new NotFoundException("Post not found"));
    }
}
