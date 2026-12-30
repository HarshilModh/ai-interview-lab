import pytest

from loans import clock as service_clock
from loans.seed import seed_users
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
    """The API with the seeded users and no loans."""
    seed_users()
    return Api(clock)
