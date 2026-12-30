package dev.practice.loans.service;

/** One monthly payment of a loan's schedule. */
public record Installment(int number, long amountCents, long principalCents, long interestCents) {}
