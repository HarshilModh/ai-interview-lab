package dev.practice.board.service;

import dev.practice.board.error.BadRequestException;
import dev.practice.board.model.OutboxEmail;
import dev.practice.board.model.ResetToken;
import dev.practice.board.model.User;
import dev.practice.board.repository.OutboxRepository;
import dev.practice.board.repository.ResetTokenRepository;
import dev.practice.board.repository.UserRepository;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

@Service
public class PasswordResetService {
    private static final Duration LINK_LIFETIME = Duration.ofMinutes(30);
    private static final int MIN_PASSWORD_LENGTH = 8;

    private final UserRepository users;
    private final ResetTokenRepository tokens;
    private final OutboxRepository outbox;
    private final Clock clock;

    PasswordResetService(UserRepository users, ResetTokenRepository tokens, OutboxRepository outbox, Clock clock) {
        this.users = users;
        this.tokens = tokens;
        this.outbox = outbox;
        this.clock = clock;
    }

    /**
     * Emails a reset link if the address has an account. The answer is the same
     * either way, so the endpoint cannot be used to find out who has an account.
     */
    @Transactional
    public void requestReset(JsonNode email) {
        if (!email.isString() || email.stringValue().isBlank()) {
            throw new BadRequestException("email is required");
        }
        User user = users.findByEmailIgnoreCase(email.stringValue().strip()).orElse(null);
        if (user == null) {
            return;
        }

        // Only the newest link works.
        tokens.deleteUnused(user.getId());

        String token = Passwords.random();
        Instant now = clock.instant();
        tokens.save(new ResetToken(user.getId(), Passwords.hashToken(token), now.plus(LINK_LIFETIME)));
        outbox.save(new OutboxEmail(
            user.getEmail(),
            "Reset your password",
            "Someone asked to reset your password. Open https://board.example/reset?token=" + token
                + " within 30 minutes to choose a new one.",
            now));
    }

    @Transactional
    public void resetPassword(String token, JsonNode password) {
        if (!password.isString() || password.stringValue().length() < MIN_PASSWORD_LENGTH) {
            throw new BadRequestException("The new password must be at least " + MIN_PASSWORD_LENGTH + " characters");
        }

        ResetToken stored = tokens.findByTokenHash(Passwords.hashToken(token)).orElse(null);
        if (stored == null || stored.getUsedAt() != null || isExpired(stored)) {
            throw new BadRequestException("This reset link is invalid or has expired");
        }

        String salt = Passwords.random();
        User user = users.findById(stored.getUserId()).orElseThrow();
        user.setPassword(Passwords.hash(password.stringValue(), salt), salt);
        stored.setUsedAt(clock.instant());
    }

    private boolean isExpired(ResetToken token) {
        return !clock.instant().isBefore(token.getExpiresAt());
    }
}
