from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from watchlists.errors import BadRequest
from watchlists.ids import parse_id
from watchlists.serializers.lists import ListItemSerializer, WatchlistSerializer
from watchlists.serializers.movies import MovieSerializer
from watchlists.services import list_service, recommendation_service
from watchlists.views.body import field


class ListCollectionView(APIView):
    def post(self, request):
        watchlist = list_service.create_list(field(request, "name"))
        return Response(WatchlistSerializer(watchlist).data, status=status.HTTP_201_CREATED)


class ListDetailView(APIView):
    def get(self, request, list_id: str):
        watchlist = list_service.get_list(parse_id(list_id, "id"))
        items = list_service.items_of(watchlist)
        return Response({**WatchlistSerializer(watchlist).data, "items": ListItemSerializer(items, many=True).data})


class ItemCollectionView(APIView):
    def post(self, request, list_id: str):
        item = list_service.add_item(parse_id(list_id, "id"), parse_id(field(request, "movieId"), "movieId"))
        return Response(ListItemSerializer(item).data, status=status.HTTP_201_CREATED)


class ItemDetailView(APIView):
    def patch(self, request, list_id: str, movie_id: str):
        item = list_service.mark_watched(
            parse_id(list_id, "id"), parse_id(movie_id, "movieId"), field(request, "watched")
        )
        return Response(ListItemSerializer(item).data)

    def delete(self, request, list_id: str, movie_id: str):
        list_service.remove_item(parse_id(list_id, "id"), parse_id(movie_id, "movieId"))
        return Response(status=status.HTTP_204_NO_CONTENT)


class RecommendationsView(APIView):
    def get(self, request, list_id: str):
        raw = request.query_params.get("limit", str(recommendation_service.DEFAULT_LIMIT))
        limit = int(raw) if raw.isascii() and raw.isdigit() else 0
        if limit < 1:
            raise BadRequest("limit must be a positive integer")
        movies = recommendation_service.recommend(parse_id(list_id, "id"), limit)
        return Response({"items": MovieSerializer(movies, many=True).data})
