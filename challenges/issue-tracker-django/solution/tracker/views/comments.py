from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from tracker.ids import parse_id
from tracker.services import comment_service


class CommentDetailView(APIView):
    def delete(self, request, comment_id: str):
        comment_service.delete_comment(request.user, parse_id(comment_id, "id"))
        return Response(status=status.HTTP_204_NO_CONTENT)
