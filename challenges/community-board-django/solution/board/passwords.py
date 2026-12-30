import hashlib
import hmac
import secrets


def hash_password(password: str, salt: str) -> str:
    # A low cost keeps the tests fast; a real deployment would use a higher one.
    return hashlib.scrypt(password.encode(), salt=salt.encode(), n=1024, r=8, p=1, dklen=32).hex()


def new_salt() -> str:
    return secrets.token_hex(16)


def verify_password(password: str, password_hash: str, salt: str) -> bool:
    return hmac.compare_digest(hash_password(password, salt), password_hash)


def new_token() -> str:
    """A random token to put in a link. Only its hash is stored."""
    return secrets.token_hex(16)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()
