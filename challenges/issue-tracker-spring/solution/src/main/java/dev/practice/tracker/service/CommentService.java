package dev.practice.tracker.service;

import dev.practice.tracker.error.BadRequestException;
import dev.practice.tracker.error.ForbiddenException;
import dev.practice.tracker.error.NotFoundException;
import dev.practice.tracker.model.Comment;
import dev.practice.tracker.model.Issue;
import dev.practice.tracker.model.Project;
import dev.practice.tracker.model.User;
import dev.practice.tracker.repository.CommentRepository;
import dev.practice.tracker.repository.IssueRepository;
import java.time.Instant;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

@Service
public class CommentService {
    private final CommentRepository comments;
    private final IssueRepository issueRepository;
    private final IssueService issues;
    private final ProjectService projects;

    CommentService(
        CommentRepository comments, IssueRepository issueRepository, IssueService issues, ProjectService projects) {
        this.comments = comments;
        this.issueRepository = issueRepository;
        this.issues = issues;
        this.projects = projects;
    }

    public List<Comment> listComments(User user, long issueId) {
        issues.requireIssueForMember(user, issueId);
        return comments.findByIssueIdOrderById(issueId);
    }

    @Transactional
    public Comment addComment(User user, long issueId, JsonNode body) {
        Issue issue = issues.requireIssueForMember(user, issueId);
        if (!body.isString() || body.stringValue().isBlank()) {
            throw new BadRequestException("body is required");
        }
        Comment comment =
            comments.save(new Comment(issue.getId(), user.getId(), body.stringValue().strip(), Instant.now()));
        issueRepository.incrementCommentCount(issue.getId());
        return comment;
    }

    /** Only the comment's author or the project's owner may delete a comment. */
    @Transactional
    public void deleteComment(User user, long commentId) {
        Comment comment =
            comments.findById(commentId).orElseThrow(() -> new NotFoundException("Comment not found"));
        Issue issue = issues.requireIssueForMember(user, comment.getIssueId());
        Project project = projects.requireProject(issue.getProjectId());

        boolean isAuthor = comment.getAuthorId().equals(user.getId());
        boolean isOwner = project.getOwnerId().equals(user.getId());
        if (!isAuthor && !isOwner) {
            throw new ForbiddenException("Only the author or the project owner can delete this comment");
        }

        comments.delete(comment);
        issueRepository.decrementCommentCount(issue.getId());
    }
}
