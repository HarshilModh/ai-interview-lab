from board.models import Role, User
from board.passwords import hash_password

# Ids are fixed so tests and the README can refer to them. Every seeded
# password is the user's name in lower case followed by "-password-1".
USERS = [
    (1, "Mia", Role.MEMBER),
    (2, "Noor", Role.MEMBER),
    (3, "Oli", Role.MEMBER),
    (4, "Pat", Role.MODERATOR),
    (5, "Quinn", Role.MEMBER),
]


def seed_users() -> None:
    for id, name, role in USERS:
        salt = f"seed-salt-{id}"
        User.objects.create(
            id=id,
            name=name,
            email=f"{name.lower()}@example.com",
            role=role,
            password_hash=hash_password(f"{name.lower()}-password-1", salt),
            password_salt=salt,
        )
