package dev.practice.booking.web;

import dev.practice.booking.model.Booking;
import dev.practice.booking.model.User;
import dev.practice.booking.service.BookingService;
import dev.practice.booking.service.Fields;
import dev.practice.booking.service.Waitlist;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

@RestController
class BookingController {
    private final BookingService bookings;
    private final Waitlist waitlist;

    BookingController(BookingService bookings, Waitlist waitlist) {
        this.bookings = bookings;
        this.waitlist = waitlist;
    }

    @GetMapping("/events/{id:\\d+}/bookings")
    PageView<BookingView> listForEvent(
        @RequestAttribute User user, @PathVariable long id, @RequestParam Map<String, String> query) {
        return PageView.of(bookings.listForEvent(user, id, query), this::view);
    }

    @PostMapping("/events/{id:\\d+}/bookings")
    @ResponseStatus(HttpStatus.CREATED)
    BookingView book(@RequestAttribute User user, @PathVariable long id, @RequestBody JsonNode body) {
        Fields fields = new Fields(body);
        long seats = fields.wholeNumber("seats", 1, Long.MAX_VALUE);
        fields.check();
        return view(bookings.book(user, id, seats));
    }

    @GetMapping("/bookings")
    PageView<BookingView> listMine(@RequestAttribute User user, @RequestParam Map<String, String> query) {
        return PageView.of(bookings.listMine(user, query), this::view);
    }

    @GetMapping("/bookings/{id:\\d+}")
    BookingView get(@RequestAttribute User user, @PathVariable long id) {
        return view(bookings.getBooking(user, id));
    }

    @PostMapping("/bookings/{id:\\d+}/cancel")
    BookingView cancel(@RequestAttribute User user, @PathVariable long id) {
        return view(bookings.cancel(user, id));
    }

    private BookingView view(Booking booking) {
        return BookingView.of(booking, waitlist.position(booking));
    }
}
