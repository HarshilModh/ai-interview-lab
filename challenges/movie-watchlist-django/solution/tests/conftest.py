import pytest

from tests.helpers import Api
from watchlists.seed import seed_movies


@pytest.fixture
def api(db) -> Api:
    """The API with the movie catalogue and no lists."""
    seed_movies()
    return Api()
