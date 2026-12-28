from dataclasses import dataclass
from typing import Mapping

from watchlists.errors import BadRequest

DEFAULT_PAGE_SIZE = 10
MAX_PAGE_SIZE = 50


@dataclass(frozen=True)
class PageRequest:
    page: int
    page_size: int

    @property
    def offset(self) -> int:
        """Number of rows to skip to reach the first row of the page."""
        return (self.page - 1) * self.page_size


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
