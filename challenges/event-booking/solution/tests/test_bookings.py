import pytest

from tests.helpers import ADA, BEN, CLEO, DEV


class TestBooking:
    def test_returns_the_new_booking(self, api):
        event = api.event(price_cents=1500)
        res = api.post(f"/events/{event}/bookings", BEN, seats=2)
        assert res.status_code == 201
        assert res.json() == {
            "id": res.json()["id"],
            "event_id": event,
            "event_title": "Pottery workshop",
            "user": {"id": BEN, "name": "Ben"},
            "seats": 2,
            "status": "confirmed",
            "total_cents": 3000,
            "waitlist_position": None,
            "created_at": "2026-03-02T09:00:00Z",
        }

    def test_can_take_the_last_seats(self, api):
        event = api.event(capacity=5)
        api.book(BEN, event, seats=3)
        assert api.status(api.book(CLEO, event, seats=2)) == "confirmed"

    @pytest.mark.parametrize("seats", [0, -1, "many", None])
    def test_rejects_an_invalid_number_of_seats(self, api, seats):
        assert api.post(f"/events/{api.event()}/bookings", BEN, seats=seats).status_code == 400

    def test_rejects_more_seats_than_the_event_has(self, api):
        event = api.event(capacity=2)
        assert api.post(f"/events/{event}/bookings", BEN, seats=3).status_code == 409

    def test_unknown_event_is_404(self, api):
        assert api.post("/events/999/bookings", BEN, seats=1).status_code == 404

    def test_refused_once_the_event_has_started(self, api):
        event = api.event(days=1)
        api.clock.advance(days=1)
        assert api.post(f"/events/{event}/bookings", BEN, seats=1).status_code == 409

    def test_refused_for_a_cancelled_event(self, api):
        event = api.event()
        api.post(f"/events/{event}/cancel")
        assert api.post(f"/events/{event}/bookings", BEN, seats=1).status_code == 409


class TestSeatsPerPerson:
    def test_at_most_six_over_all_bookings(self, api):
        event = api.event(capacity=20)
        api.book(BEN, event, seats=4)
        assert api.post(f"/events/{event}/bookings", BEN, seats=3).status_code == 409
        assert api.post(f"/events/{event}/bookings", BEN, seats=2).status_code == 201

    def test_waiting_seats_count(self, api):
        event = api.event(capacity=6)
        api.book(CLEO, event, seats=5)
        api.book(BEN, event, seats=4)
        assert api.post(f"/events/{event}/bookings", BEN, seats=3).status_code == 409

    def test_cancelled_seats_do_not_count(self, api):
        event = api.event(capacity=20)
        api.post(f"/bookings/{api.book(BEN, event, seats=6)}/cancel", BEN)
        assert api.post(f"/events/{event}/bookings", BEN, seats=6).status_code == 201

    def test_each_event_has_its_own_limit(self, api):
        api.book(BEN, api.event(), seats=6)
        assert api.post(f"/events/{api.event()}/bookings", BEN, seats=6).status_code == 201


class TestPrices:
    def total(self, api, price_cents, seats):
        event = api.event(price_cents=price_cents)
        return api.post(f"/events/{event}/bookings", BEN, seats=seats).json()["total_cents"]

    def test_three_seats_pay_the_full_price(self, api):
        assert self.total(api, 1000, 3) == 3000

    def test_four_seats_get_ten_percent_off(self, api):
        assert self.total(api, 1000, 4) == 3600

    def test_the_discount_is_rounded_half_up_on_the_whole_booking(self, api):
        assert self.total(api, 1249, 5) == 5620

    def test_a_free_event_costs_nothing(self, api):
        assert self.total(api, 0, 5) == 0


class TestOneBooking:
    def test_seen_by_its_owner_and_the_organizer(self, api):
        booking = api.book(BEN, api.event())
        assert api.get(f"/bookings/{booking}", BEN).status_code == 200
        assert api.get(f"/bookings/{booking}", ADA).status_code == 200

    def test_hidden_from_everyone_else(self, api):
        booking = api.book(BEN, api.event())
        assert api.get(f"/bookings/{booking}", CLEO).status_code == 403

    def test_unknown_booking_is_404(self, api):
        assert api.get("/bookings/999", BEN).status_code == 404


class TestMyBookings:
    def test_newest_first_with_cancelled_ones(self, api):
        event = api.event()
        first = api.book(BEN, event)
        second = api.book(BEN, event)
        third = api.book(BEN, event)
        api.post(f"/bookings/{second}/cancel", BEN)
        res = api.get("/bookings", BEN)
        assert [(b["id"], b["status"]) for b in res.json()["items"]] == [
            (third, "confirmed"), (second, "cancelled"), (first, "confirmed"),
        ]

    def test_only_your_own(self, api):
        event = api.event()
        api.book(CLEO, event)
        mine = api.book(DEV, event)
        assert [b["id"] for b in api.get("/bookings", DEV).json()["items"]] == [mine]
