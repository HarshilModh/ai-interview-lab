from django.db import models
from django.utils import timezone

from watchlists.models.movie import Movie


class Watchlist(models.Model):
    name = models.TextField()
    created_at = models.DateTimeField(default=timezone.now)


class ListItem(models.Model):
    watchlist = models.ForeignKey(Watchlist, on_delete=models.CASCADE, related_name="items")
    movie = models.ForeignKey(Movie, on_delete=models.PROTECT, related_name="+")
    watched = models.BooleanField(default=False)
    added_at = models.DateTimeField(default=timezone.now)
