package dev.practice.booking.web;

import dev.practice.booking.service.Page;
import java.util.List;
import java.util.function.Function;

/** One page of a list as the API shows it. */
record PageView<T>(List<T> items, long total, long page, long pageSize) {
    static <S, T> PageView<T> of(Page<S> page, Function<S, T> toView) {
        return new PageView<>(
            page.items().stream().map(toView).toList(),
            page.total(),
            page.request().page(),
            page.request().pageSize());
    }
}
