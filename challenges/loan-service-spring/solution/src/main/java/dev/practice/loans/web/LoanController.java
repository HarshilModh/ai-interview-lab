package dev.practice.loans.web;

import dev.practice.loans.model.Payment;
import dev.practice.loans.model.User;
import dev.practice.loans.service.Ids;
import dev.practice.loans.service.Installment;
import dev.practice.loans.service.LoanService;
import dev.practice.loans.service.LoanView;
import dev.practice.loans.service.PaymentService;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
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
@RequestMapping("/loans")
class LoanController {
    record Schedule(List<Installment> installments) {}

    private final LoanService loans;
    private final PaymentService payments;

    LoanController(LoanService loans, PaymentService payments) {
        this.loans = loans;
        this.payments = payments;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    LoanView request(@RequestAttribute User user, @RequestBody JsonNode body) {
        return loans.requestLoan(user, body);
    }

    @GetMapping
    Items<LoanView> list(@RequestAttribute User user, @RequestParam(required = false) String status) {
        return new Items<>(loans.listLoans(user, status));
    }

    @GetMapping("/{id}")
    LoanView get(@RequestAttribute User user, @PathVariable String id) {
        return loans.getLoan(user, Ids.parse(id, "id"));
    }

    @GetMapping("/{id}/schedule")
    Schedule getSchedule(@RequestAttribute User user, @PathVariable String id) {
        return new Schedule(loans.getSchedule(user, Ids.parse(id, "id")));
    }

    @PostMapping("/{id}/fund")
    LoanView fund(@RequestAttribute User user, @PathVariable String id) {
        return loans.fund(user, Ids.parse(id, "id"));
    }

    @GetMapping("/{id}/payments")
    Items<Payment> listPayments(@RequestAttribute User user, @PathVariable String id) {
        return new Items<>(payments.listPayments(user, Ids.parse(id, "id")));
    }

    @PostMapping("/{id}/payments")
    LoanView pay(@RequestAttribute User user, @PathVariable String id, @RequestBody JsonNode body) {
        return payments.pay(user, Ids.parse(id, "id"), body.path("amountCents"));
    }
}
