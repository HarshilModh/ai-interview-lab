package dev.practice.tracker.service;

import dev.practice.tracker.error.BadRequestException;
import dev.practice.tracker.error.ConflictException;
import dev.practice.tracker.error.NotFoundException;
import dev.practice.tracker.model.Issue;
import dev.practice.tracker.model.Priority;
import dev.practice.tracker.model.Status;
import dev.practice.tracker.model.User;
import dev.practice.tracker.repository.IssueRepository;
import java.time.Instant;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

@Service
public class IssueService {
    private static final String UNKNOWN_STATUS = "status must be one of open, in_progress, closed";

    private final IssueRepository issues;
    private final ProjectService projects;

    IssueService(IssueRepository issues, ProjectService projects) {
        this.issues = issues;
        this.projects = projects;
    }

    /** A page of a project's issues; status and assignee are null when the request does not filter by them. */
    public IssuePage listIssues(User user, long projectId, String status, String assignee, PageRequest page) {
        projects.requireMember(projectId, user.getId());
        Status wanted = status == null ? null : parseStatus(status);

        if (assignee != null) {
            long assigneeId = Ids.parse(assignee, "assignee");
            return new IssuePage(
                issues.findByAssignee(projectId, assigneeId, wanted, page.pageSize(), page.offset()),
                issues.countByAssignee(projectId, assigneeId, wanted),
                page.page(),
                page.pageSize());
        }
        return new IssuePage(
            issues.findByProject(projectId, wanted, page.pageSize(), page.offset()),
            issues.countByProject(projectId, wanted),
            page.page(),
            page.pageSize());
    }

    @Transactional
    public Issue createIssue(User user, long projectId, JsonNode input) {
        projects.requireMember(projectId, user.getId());

        JsonNode title = input.path("title");
        if (!title.isString() || title.stringValue().isBlank()) {
            throw new BadRequestException("title is required");
        }

        Priority priority = Priority.MEDIUM;
        if (input.hasNonNull("priority")) {
            priority = Priority.parse(input.path("priority").asString(""))
                .orElseThrow(() -> new BadRequestException("priority must be low, medium or high"));
        }

        Long assigneeId = parseAssignee(projectId, input.path("assigneeId"));
        return issues.save(
            new Issue(projectId, title.stringValue().strip(), priority, assigneeId, user.getId(), Instant.now()));
    }

    @Transactional
    public Issue changeStatus(User user, long issueId, String status) {
        Issue issue = requireIssueForMember(user, issueId);
        Status next = parseStatus(status);
        if (!Workflow.canMove(issue.getStatus(), next)) {
            throw new ConflictException(
                "An issue cannot go from " + issue.getStatus().text() + " to " + status);
        }
        issues.setStatus(issueId, next);
        return requireIssue(issueId);
    }

    @Transactional
    public Issue assign(User user, long issueId, JsonNode assigneeId) {
        Issue issue = requireIssueForMember(user, issueId);
        issues.setAssignee(issueId, parseAssignee(issue.getProjectId(), assigneeId));
        return requireIssue(issueId);
    }

    public Issue requireIssue(long issueId) {
        return issues.findById(issueId).orElseThrow(() -> new NotFoundException("Issue not found"));
    }

    /** The issue, if the user belongs to its project. */
    public Issue requireIssueForMember(User user, long issueId) {
        Issue issue = requireIssue(issueId);
        projects.requireMember(issue.getProjectId(), user.getId());
        return issue;
    }

    private static Status parseStatus(String text) {
        return Status.parse(text).orElseThrow(() -> new BadRequestException(UNKNOWN_STATUS));
    }

    private Long parseAssignee(long projectId, JsonNode raw) {
        if (raw.isMissingNode() || raw.isNull()) return null;
        long assigneeId = Ids.parse(raw.asString(""), "assigneeId");
        if (!projects.isMember(projectId, assigneeId)) {
            throw new BadRequestException("The assignee must be a member of the project");
        }
        return assigneeId;
    }
}
