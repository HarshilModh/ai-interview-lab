package dev.practice.tracker.service;

import dev.practice.tracker.error.ForbiddenException;
import dev.practice.tracker.error.NotFoundException;
import dev.practice.tracker.model.Project;
import dev.practice.tracker.model.ProjectOfUser;
import dev.practice.tracker.repository.MembershipRepository;
import dev.practice.tracker.repository.ProjectRepository;
import java.util.List;
import org.springframework.stereotype.Service;

@Service
public class ProjectService {
    private final ProjectRepository projects;
    private final MembershipRepository memberships;

    ProjectService(ProjectRepository projects, MembershipRepository memberships) {
        this.projects = projects;
        this.memberships = memberships;
    }

    public List<ProjectOfUser> listForUser(long userId) {
        return memberships.findProjectsOf(userId);
    }

    public Project requireProject(long projectId) {
        return projects.findById(projectId).orElseThrow(() -> new NotFoundException("Project not found"));
    }

    /** The project, if the user belongs to it. */
    public Project requireMember(long projectId, long userId) {
        Project project = requireProject(projectId);
        if (!isMember(projectId, userId)) {
            throw new ForbiddenException("You are not a member of this project");
        }
        return project;
    }

    public boolean isMember(long projectId, long userId) {
        return memberships.existsByProjectIdAndUserId(projectId, userId);
    }
}
