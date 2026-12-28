package dev.practice.tracker.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "issues")
public class Issue {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "project_id")
    private Long projectId;

    private String title;

    @Enumerated(EnumType.STRING)
    private Status status;

    @Enumerated(EnumType.STRING)
    private Priority priority;

    @Column(name = "assignee_id")
    private Long assigneeId;

    @Column(name = "created_by")
    private Long createdBy;

    @Column(name = "comment_count")
    private int commentCount;

    @Column(name = "created_at")
    private Instant createdAt;

    protected Issue() {}

    public Issue(
        Long projectId, String title, Priority priority, Long assigneeId, Long createdBy, Instant createdAt) {
        this.projectId = projectId;
        this.title = title;
        this.status = Status.OPEN;
        this.priority = priority;
        this.assigneeId = assigneeId;
        this.createdBy = createdBy;
        this.createdAt = createdAt;
    }

    public Long getId() {
        return id;
    }

    public Long getProjectId() {
        return projectId;
    }

    public String getTitle() {
        return title;
    }

    public Status getStatus() {
        return status;
    }

    public Priority getPriority() {
        return priority;
    }

    public Long getAssigneeId() {
        return assigneeId;
    }

    public Long getCreatedBy() {
        return createdBy;
    }

    public int getCommentCount() {
        return commentCount;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
