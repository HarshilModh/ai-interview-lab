from loans.models import Role, User

# Ids are fixed so tests and the README can refer to them.
USERS = [(1, "Ana", Role.BORROWER), (2, "Bo", Role.BORROWER), (3, "Lou", Role.LENDER)]


def seed_users() -> None:
    User.objects.bulk_create(User(id=id, name=name, role=role) for id, name, role in USERS)
