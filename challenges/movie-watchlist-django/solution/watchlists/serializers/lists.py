from rest_framework import serializers

from watchlists.models import ListItem, Watchlist


class WatchlistSerializer(serializers.ModelSerializer):
    createdAt = serializers.DateTimeField(source="created_at")

    class Meta:
        model = Watchlist
        fields = ["id", "name", "createdAt"]


class ListItemSerializer(serializers.ModelSerializer):
    listId = serializers.IntegerField(source="watchlist_id")
    movieId = serializers.IntegerField(source="movie_id")
    addedAt = serializers.DateTimeField(source="added_at")

    class Meta:
        model = ListItem
        fields = ["listId", "movieId", "watched", "addedAt"]
