from django.db.models import QuerySet
from rest_framework import serializers

DEFAULT_PAGE_SIZE = 20
MAX_PAGE_SIZE = 50


class PageSerializer(serializers.Serializer):
    page = serializers.IntegerField(min_value=1, default=1)
    page_size = serializers.IntegerField(min_value=1, max_value=MAX_PAGE_SIZE, default=DEFAULT_PAGE_SIZE)


def paginate(rows: QuerySet, query_params, serializer: type[serializers.ModelSerializer]) -> dict:
    """One page of the rows, as {items, total, page, page_size}. Pages start at 1."""
    params = PageSerializer(data=query_params)
    params.is_valid(raise_exception=True)
    page, page_size = params.validated_data["page"], params.validated_data["page_size"]
    start = (page - 1) * page_size
    return {
        "items": serializer(rows[start : start + page_size], many=True).data,
        "total": rows.count(),
        "page": page,
        "page_size": page_size,
    }
