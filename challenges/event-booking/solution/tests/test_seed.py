from bookings.seed import seed_events
from tests.helpers import BEN, CLEO


def test_the_service_starts_with_upcoming_events_and_a_waitlist(api):
    seed_events()
    events = api.get("/events").json()["items"]
    assert {event["title"] for event in events} == {"Pottery workshop", "Chess evening", "Rooftop concert"}
    assert api.get("/bookings", BEN).json()["items"][0]["status"] == "confirmed"
    assert api.get("/bookings", CLEO).json()["items"][0]["status"] == "waitlisted"
