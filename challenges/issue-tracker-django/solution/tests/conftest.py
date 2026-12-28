import pytest

from tests.helpers import Api
from tracker.seed import seed


@pytest.fixture
def api(db) -> Api:
    """The API with the seeded users and projects, and no issues."""
    seed()
    return Api()
