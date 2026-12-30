from tests.helpers import BEN, CLEO, DEV, ELI


class TestJoining:
    def test_a_booking_that_does_not_fit_waits(self, api):
        event = api.event(capacity=5)
        api.book(BEN, event, seats=4)
        assert api.status(api.book(CLEO, event, seats=2)) == "waitlisted"

    def test_a_booking_that_fits_still_waits_behind_others(self, api):
        event = api.event(capacity=5)
        api.book(BEN, event, seats=4)
        api.book(CLEO, event, seats=2)
        assert api.status(api.book(DEV, event, seats=1)) == "waitlisted"

    def test_position_counts_from_one(self, api):
        event = api.event(capacity=1)
        api.book(BEN, event)
        waiting = [api.book(user, event) for user in (CLEO, DEV, ELI)]
        assert [api.get(f"/bookings/{b}").json()["waitlist_position"] for b in waiting] == [1, 2, 3]


class TestFillingFreeSeats:
    def test_the_longest_waiting_goes_first(self, api):
        event = api.event(capacity=2)
        taken = api.book(BEN, event, seats=2)
        first, second = api.book(CLEO, event, seats=2), api.book(DEV, event, seats=2)
        api.post(f"/bookings/{taken}/cancel", BEN)
        assert (api.status(first), api.status(second)) == ("confirmed", "waitlisted")

    def test_several_bookings_can_be_confirmed_at_once(self, api):
        event = api.event(capacity=4)
        taken = api.book(BEN, event, seats=4)
        waiting = [api.book(user, event, seats=1) for user in (CLEO, DEV, ELI)]
        api.post(f"/bookings/{taken}/cancel", BEN)
        assert [api.status(b) for b in waiting] == ["confirmed"] * 3
        assert api.get(f"/events/{event}").json()["seats_left"] == 1

    def test_a_small_booking_does_not_overtake_a_large_one(self, api):
        event = api.event(capacity=4)
        api.book(BEN, event, seats=2)
        taken = api.book(CLEO, event, seats=2)
        large, small = api.book(DEV, event, seats=3), api.book(ELI, event, seats=1)
        api.post(f"/bookings/{taken}/cancel", CLEO)
        assert (api.status(large), api.status(small)) == ("waitlisted", "waitlisted")

    def test_a_large_booking_leaving_the_queue_lets_the_next_in(self, api):
        event = api.event(capacity=4)
        api.book(BEN, event, seats=3)
        large, small = api.book(DEV, event, seats=3), api.book(ELI, event, seats=1)
        api.post(f"/bookings/{large}/cancel", DEV)
        assert api.status(small) == "confirmed"

    def test_added_seats_go_to_the_waitlist(self, api):
        event = api.event(capacity=2)
        api.book(BEN, event, seats=2)
        waiting = api.book(CLEO, event, seats=2)
        res = api.patch(f"/events/{event}/capacity", capacity=5)
        assert api.status(waiting) == "confirmed"
        assert (res.json()["seats_left"], res.json()["waiting"]) == (1, 0)
