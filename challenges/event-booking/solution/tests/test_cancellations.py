from tests.helpers import ADA, BEN, CLEO


def cancel(api, booking, user):
    return api.post(f"/bookings/{booking}/cancel", user)


class TestCancellingABooking:
    def test_frees_its_seats(self, api):
        event = api.event(capacity=5)
        booking = api.book(BEN, event, seats=5)
        res = cancel(api, booking, BEN)
        assert (res.status_code, res.json()["status"]) == (200, "cancelled")
        assert api.get(f"/events/{event}").json()["seats_left"] == 5

    def test_cannot_be_done_twice(self, api):
        booking = api.book(BEN, api.event())
        cancel(api, booking, BEN)
        assert cancel(api, booking, BEN).status_code == 409

    def test_nobody_else_can_do_it(self, api):
        booking = api.book(BEN, api.event())
        assert cancel(api, booking, CLEO).status_code == 403
        assert api.status(booking) == "confirmed"


class TestNotice:
    """Confirmed seats need a day of notice. Booking moves the clock on by a minute."""

    def test_in_time_exactly_a_day_before(self, api):
        booking = api.book(BEN, api.event(days=2))
        api.clock.advance(hours=23, minutes=59)
        assert cancel(api, booking, BEN).status_code == 200

    def test_too_late_within_a_day_of_the_start(self, api):
        booking = api.book(BEN, api.event(days=1))
        assert cancel(api, booking, BEN).status_code == 409
        assert api.status(booking) == "confirmed"

    def test_the_organizer_needs_none(self, api):
        booking = api.book(BEN, api.event(days=1))
        assert cancel(api, booking, ADA).status_code == 200

    def test_a_waiting_booking_needs_none(self, api):
        event = api.event(days=1, capacity=2)
        api.book(CLEO, event, seats=2)
        waiting = api.book(BEN, event)
        assert cancel(api, waiting, BEN).status_code == 200

    def test_nobody_can_cancel_after_the_start(self, api):
        booking = api.book(BEN, api.event(days=1))
        api.clock.advance(days=1)
        assert cancel(api, booking, ADA).status_code == 409
