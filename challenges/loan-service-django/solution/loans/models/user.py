from django.db import models


class Role(models.TextChoices):
    BORROWER = "borrower"
    LENDER = "lender"


class User(models.Model):
    name = models.TextField()
    role = models.CharField(max_length=10, choices=Role.choices)
