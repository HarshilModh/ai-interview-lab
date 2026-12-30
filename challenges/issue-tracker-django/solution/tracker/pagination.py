from collections.abc import Mapping
from dataclasses import dataclass
from typing import Generic, TypeVar

from django.db.models import Model, QuerySet

from tracker.errors import BadRequest

DEFAULT_PAGE_SIZE = 20
MAX_PAGE_SIZE = 100

T = TypeVar("T", bound=Model)


@dataclass(frozen=True)
class PageRequest:
    page: int
    page_size: int

    @property
    def offset(self) -> int:
        """Number of rows to skip to reach the first row of the page."""
        return (self.page - 1) * self.page_size


@dataclass(frozen=True)
class Page(Generic[T]):
    items: list[T]
    total: int
    request: PageRequest


def take_page(rows: QuerySet[T], request: PageRequest) -> Page[T]:
    """One page of a sorted query, and how many rows it has in total."""
    items = list(rows[request.offset : request.offset + request.page_size])
    return Page(items, rows.count(), request)


def positive_int(raw: str | None, name: str, default: int) -> int:
    """A whole number of at least 1 from the query string."""
    if raw is None:
        return default
    try:
        value = int(raw)
    except ValueError:
        value = -1
    if value < 1:
        raise BadRequest(f"{name} must be a positive integer")
    return value


def parse_page_request(query: Mapping[str, str]) -> PageRequest:
    page = positive_int(query.get("page"), "page", 1)
    page_size = positive_int(query.get("pageSize"), "pageSize", DEFAULT_PAGE_SIZE)
    return PageRequest(page, min(page_size, MAX_PAGE_SIZE))
