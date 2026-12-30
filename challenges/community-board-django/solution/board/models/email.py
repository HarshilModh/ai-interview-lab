from django.db import models


class OutboxEmail(models.Model):
    """An email the service sends. A mail relay (not part of this service) delivers it."""

    to_email = models.CharField(max_length=200)
    subject = models.TextField()
    body = models.TextField()
    sent_at = models.DateTimeField()

    class Meta:
        db_table = "outbox"
