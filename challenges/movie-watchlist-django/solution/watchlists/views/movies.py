from rest_framework.response import Response
from rest_framework.views import APIView

from watchlists.ids import parse_id
from watchlists.pagination import parse_page_request
from watchlists.serializers.movies import MovieSerializer
from watchlists.services import movie_service


class MovieListView(APIView):
    def get(self, request):
        page = parse_page_request(request.query_params)
        items, total = movie_service.browse(page, request.query_params.get("genre"))
        return Response({
            "items": MovieSerializer(items, many=True).data,
            "total": total,
            "page": page.page,
            "pageSize": page.page_size,
        })


class MovieDetailView(APIView):
    def get(self, request, movie_id: str):
        return Response(MovieSerializer(movie_service.get_movie(parse_id(movie_id, "id"))).data)
