import pytest

from board import clock as service_clock
from board.seed import seed_users
from tests.helpers import Api, FakeClock


@pytest.fixture
def clock():
    """The service's clock, standing still until the test moves it."""
    fake = FakeClock()
    previous = service_clock.use(fake)
    yield fake
    service_clock.use(previous)


@pytest.fixture
def api(db, clock) -> Api:
    """The API with the seeded users and an empty board."""
    seed_users()
    return Api(clock)
