from django.db import models


class Role(models.TextChoices):
    MEMBER = "member"
    MODERATOR = "moderator"


class User(models.Model):
    name = models.TextField()
    email = models.CharField(max_length=200, unique=True)
    role = models.CharField(max_length=10, choices=Role.choices)
    password_hash = models.CharField(max_length=64)
    password_salt = models.CharField(max_length=64)
