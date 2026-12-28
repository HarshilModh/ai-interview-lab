# Loan Service

A small REST service for personal loans: borrowers request a loan, a lender funds it, and the borrower repays it in monthly installments.

## Layout

| Folder | Role |
|---|---|
| `web` | HTTP handlers and the current user: parse the request, call a service, shape the response |
| `service` | Business rules: who may do what, loan states, the repayment schedule |
| `repository` | Database queries (Spring Data JPA) |
| `model` | Tables and allowed values |
| `error` | Error responses |
| `ClockConfiguration.java` | Where the service reads the time (tests pass their own clock) |
| `src/main/resources` | Settings, the schema and the seeded users (H2, in memory) |
| `src/test` | API tests (JUnit) |

The first six are in `src/main/java/dev/practice/loans`.

## Who is asking

Every request names the acting user in an `X-User-Id` header (a stand-in for real authentication). A missing or unknown user gets 401. Seeded users: 1 Ana and 2 Bo are borrowers, 3 Lou is a lender.

Borrowers request and repay their own loans and see only their own. Lenders fund loans and can see every loan.

## Money

Every amount is a whole number of cents (`amountCents`, `balanceCents`, ...). Rates are in basis points: 750 means 7.5% a year, shown as `annualRatePercent: 7.5`.

## Loan states

A loan starts `requested`. A lender funds it once (`funded`); only then can the borrower make payments. When the balance reaches zero it is `repaid` and accepts no more payments. A payment may not be more than the balance.

## Repayment schedule

Installments are monthly and equal, using the standard fixed-rate formula `P × r / (1 − (1 + r)^−n)` with `r` the yearly rate / 12, rounded to the nearest cent (a 0% loan is simply `P / n`, rounded). Each month's interest is the remaining principal × `r`, rounded to the nearest cent; the rest of the installment repays principal. The last installment settles whatever principal is left, so the schedule repays exactly the amount borrowed. `totalOwedCents` is the sum of all installments, and the balance starts there.

## API

| Method and path | Purpose |
|---|---|
| `POST /loans` | Request a loan (`{ "amountCents": 1000000, "termMonths": 12, "annualRateBps": 750 }`) |
| `GET /loans?status=` | Loans you can see, newest first. `status` may list several: `requested,funded` |
| `GET /loans/:id` | One loan |
| `GET /loans/:id/schedule` | Its installments |
| `POST /loans/:id/fund` | Fund it (lenders) |
| `POST /loans/:id/payments` | Pay (`{ "amountCents": 85000 }`); returns the loan with its new balance |
| `GET /loans/:id/payments` | Its payments, in the order they were made |

## Commands

- Run the tests: `mvn test`
- Run one file: `mvn test -Dtest=PaymentsTest`
- Start the service on port 8080: `mvn spring-boot:run`
