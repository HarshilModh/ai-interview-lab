package dev.practice.booking.web;

import dev.practice.booking.model.User;
import dev.practice.booking.service.EventService;
import dev.practice.booking.service.Fields;
import java.time.Clock;
import java.time.Instant;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/events")
class EventController {
    private static final int MAX_TITLE_LENGTH = 120;
    private static final int MAX_CAPACITY = 500;

    private final EventService events;
    private final Clock clock;

    EventController(EventService events, Clock clock) {
        this.events = events;
        this.clock = clock;
    }

    @GetMapping
    PageView<EventView> list(@RequestParam Map<String, String> query) {
        Fields fields = new Fields(query);
        boolean availableOnly = fields.flag("available");
        fields.check();
        return PageView.of(events.listUpcoming(availableOnly, query), EventView::of);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    EventView create(@RequestAttribute User user, @RequestBody JsonNode body) {
        Fields fields = new Fields(body);
        String title = fields.text("title", MAX_TITLE_LENGTH);
        Instant startsAt = fields.futureTime("starts_at", clock.instant());
        long capacity = fields.wholeNumber("capacity", 1, MAX_CAPACITY);
        long priceCents = fields.wholeNumber("price_cents", 0, Long.MAX_VALUE);
        fields.check();
        return EventView.of(events.createEvent(user, title, startsAt, (int) capacity, priceCents));
    }

    @GetMapping("/{id:\\d+}")
    EventView get(@PathVariable long id) {
        return EventView.of(events.getDetails(id));
    }

    @PatchMapping("/{id:\\d+}/capacity")
    EventView changeCapacity(@RequestAttribute User user, @PathVariable long id, @RequestBody JsonNode body) {
        Fields fields = new Fields(body);
        long capacity = fields.wholeNumber("capacity", 1, MAX_CAPACITY);
        fields.check();
        return EventView.of(events.changeCapacity(user, id, (int) capacity));
    }

    @PostMapping("/{id:\\d+}/cancel")
    EventView cancel(@RequestAttribute User user, @PathVariable long id) {
        return EventView.of(events.cancelEvent(user, id));
    }
}
