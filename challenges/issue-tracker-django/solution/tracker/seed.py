from tracker.models import Membership, Project, Role, User

# Ids are fixed so tests and the README can refer to them.
USERS = {1: "Ada", 2: "Ben", 3: "Cleo", 4: "Dev", 5: "Eli"}
PROJECTS = [(1, "Website", 1), (2, "Mobile app", 3)]
MEMBERS = [
    (1, 1, Role.OWNER),
    (1, 2, Role.MEMBER),
    (1, 3, Role.MEMBER),
    (2, 3, Role.OWNER),
    (2, 4, Role.MEMBER),
]


def seed() -> None:
    User.objects.bulk_create(User(id=id, name=name) for id, name in USERS.items())
    Project.objects.bulk_create(Project(id=id, name=name, owner_id=owner) for id, name, owner in PROJECTS)
    Membership.objects.bulk_create(
        Membership(project_id=project, user_id=user, role=role) for project, user, role in MEMBERS
    )
