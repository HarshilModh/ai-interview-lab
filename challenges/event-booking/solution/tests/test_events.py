from datetime import timedelta

import pytest

from tests.helpers import ADA, BEN, CLEO, START


class TestPublishing:
    def test_returns_the_new_event(self, api):
        res = api.post("/events", BEN, title="Chess evening", starts_at="2026-03-09T18:00:00Z", capacity=20, price_cents=500)
        assert res.status_code == 201
        assert res.json() == {
            "id": res.json()["id"],
            "title": "Chess evening",
            "organizer": {"id": BEN, "name": "Ben"},
            "starts_at": "2026-03-09T18:00:00Z",
            "capacity": 20,
            "price_cents": 500,
            "status": "scheduled",
            "seats_left": 20,
            "waiting": 0,
        }

    @pytest.mark.parametrize("field, value", [("title", "  "), ("capacity", 0), ("price_cents", -1), ("starts_at", "soon")])
    def test_rejects_an_invalid_field(self, api, field, value):
        body = {"title": "Chess evening", "starts_at": "2026-03-09T18:00:00Z", "capacity": 20, "price_cents": 500}
        res = api.post("/events", **{**body, field: value})
        assert res.status_code == 400
        assert list(res.json()["fields"]) == [field]

    def test_rejects_a_start_in_the_past(self, api):
        starts_at = (START - timedelta(hours=1)).isoformat()
        res = api.post("/events", title="Too late", starts_at=starts_at, capacity=5, price_cents=0)
        assert res.status_code == 400


class TestListing:
    def titles(self, res):
        return [event["title"] for event in res.json()["items"]]

    def test_soonest_first(self, api):
        api.event(title="Later", days=9)
        api.event(title="Sooner", days=2)
        api.event(title="Between", days=5)
        assert self.titles(api.get("/events")) == ["Sooner", "Between", "Later"]

    def test_leaves_out_events_that_have_started(self, api):
        api.event(title="Yesterday", days=1)
        api.event(title="Next week", days=7)
        api.clock.advance(days=2)
        assert self.titles(api.get("/events")) == ["Next week"]

    def test_leaves_out_cancelled_events(self, api):
        cancelled = api.event(title="Called off")
        api.event(title="Still on")
        api.post(f"/events/{cancelled}/cancel")
        assert self.titles(api.get("/events")) == ["Still on"]

    def test_available_leaves_out_full_events(self, api):
        full = api.event(title="Full", capacity=2)
        api.event(title="Has room", capacity=2)
        api.book(BEN, full, seats=2)
        assert self.titles(api.get("/events", available="true")) == ["Has room"]
        assert api.get("/events").json()["total"] == 2

    def test_second_page_continues_after_the_first(self, api):
        for day in range(1, 6):
            api.event(title=f"Day {day}", days=day)
        res = api.get("/events", page=2, page_size=2)
        assert self.titles(res) == ["Day 3", "Day 4"]
        assert (res.json()["page"], res.json()["page_size"]) == (2, 2)

    def test_total_counts_every_page(self, api):
        for day in range(1, 4):
            api.event(days=day)
        assert api.get("/events", page_size=2).json()["total"] == 3

    @pytest.mark.parametrize("query", [{"page": 0}, {"page_size": 0}, {"page_size": 51}, {"page": "two"}])
    def test_rejects_an_invalid_page(self, api, query):
        assert api.get("/events", **query).status_code == 400


class TestOneEvent:
    def test_counts_confirmed_seats_and_waiting_bookings(self, api):
        event = api.event(capacity=5)
        api.book(BEN, event, seats=3)
        api.book(CLEO, event, seats=4)
        body = api.get(f"/events/{event}").json()
        assert (body["seats_left"], body["waiting"]) == (2, 1)

    def test_unknown_event_is_404(self, api):
        res = api.get("/events/999")
        assert res.status_code == 404
        assert res.json() == {"error": "event not found"}


class TestCapacity:
    def test_organizer_adds_seats(self, api):
        event = api.event(capacity=5)
        res = api.patch(f"/events/{event}/capacity", ADA, capacity=8)
        assert res.status_code == 200
        assert (res.json()["capacity"], res.json()["seats_left"]) == (8, 8)

    def test_only_the_organizer_can_change_it(self, api):
        event = api.event(capacity=5)
        assert api.patch(f"/events/{event}/capacity", BEN, capacity=50).status_code == 403

    def test_cannot_go_below_the_confirmed_seats(self, api):
        event = api.event(capacity=5)
        api.book(BEN, event, seats=4)
        assert api.patch(f"/events/{event}/capacity", capacity=3).status_code == 409
        assert api.patch(f"/events/{event}/capacity", capacity=4).status_code == 200


class TestCancellingAnEvent:
    def test_cancels_its_bookings(self, api):
        event = api.event(capacity=3)
        confirmed = api.book(BEN, event, seats=3)
        waiting = api.book(CLEO, event, seats=1)
        res = api.post(f"/events/{event}/cancel")
        assert (res.status_code, res.json()["status"]) == (200, "cancelled")
        assert (api.status(confirmed), api.status(waiting)) == ("cancelled", "cancelled")

    def test_only_the_organizer_can_cancel_it(self, api):
        event = api.event()
        assert api.post(f"/events/{event}/cancel", BEN).status_code == 403

    def test_cannot_be_cancelled_twice(self, api):
        event = api.event()
        api.post(f"/events/{event}/cancel")
        assert api.post(f"/events/{event}/cancel").status_code == 409


class TestAttendees:
    def test_organizer_sees_active_bookings_in_order(self, api):
        event = api.event(capacity=4)
        first = api.book(BEN, event, seats=3)
        second = api.book(CLEO, event, seats=2)
        gone = api.book(BEN, event, seats=1)
        api.post(f"/bookings/{gone}/cancel", BEN)
        res = api.get(f"/events/{event}/bookings", ADA)
        assert [booking["id"] for booking in res.json()["items"]] == [first, second]

    def test_others_cannot_see_them(self, api):
        event = api.event()
        assert api.get(f"/events/{event}/bookings", BEN).status_code == 403


class TestWhoIsAsking:
    @pytest.mark.parametrize("header", [{}, {"X-User-Id": "99"}, {"X-User-Id": "ada"}])
    def test_a_missing_or_unknown_user_gets_401(self, api, header):
        res = api.client.get("/events", headers=header)
        assert res.status_code == 401
        assert "error" in res.json()

    def test_an_unknown_path_is_a_json_404(self, api):
        res = api.get("/nothing-here")
        assert (res.status_code, res.json()) == (404, {"error": "not found"})
