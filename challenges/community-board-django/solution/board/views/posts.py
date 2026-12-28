from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from board.ids import parse_id
from board.serializers.posts import PostSerializer, ReportSerializer
from board.services import moderation_service, post_service
from board.views.body import field


class BoardView(APIView):
    def get(self, request):
        posts = post_service.list_board(request.user)
        return Response({"items": PostSerializer(posts, many=True).data})

    def post(self, request):
        post = post_service.create_post(request.user, field(request, "body"))
        return Response(PostSerializer(post).data, status=status.HTTP_201_CREATED)


class PostDetailView(APIView):
    def get(self, request, post_id: str):
        post = post_service.get_post(request.user, parse_id(post_id, "id"))
        return Response(PostSerializer(post).data)


class PostReportsView(APIView):
    def post(self, request, post_id: str):
        report = moderation_service.report(request.user, parse_id(post_id, "id"), field(request, "reason"))
        return Response(ReportSerializer(report).data, status=status.HTTP_201_CREATED)


class PostUnhideView(APIView):
    def post(self, request, post_id: str):
        post = moderation_service.unhide(request.user, parse_id(post_id, "id"))
        return Response(PostSerializer(post).data)
