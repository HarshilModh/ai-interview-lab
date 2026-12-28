from django.db import models


class Movie(models.Model):
    title = models.CharField(max_length=200)
    genre = models.CharField(max_length=40)
    year = models.IntegerField()
    rating = models.FloatField()
