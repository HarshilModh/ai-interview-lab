package dev.practice.board;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.Map;
import org.junit.jupiter.api.Test;

class ResetTest extends ApiTest {
    private static final String MIA_EMAIL = "mia@example.com";

    private Answer setPassword(String token, String password) {
        return post("/password-resets/" + token, Map.of("password", password));
    }

    private Answer signIn(String password) {
        return post("/sessions", Map.of("email", MIA_EMAIL, "password", password));
    }

    @Test
    void askingForAResetAnswers202AndEmailsALinkToTheAccount() {
        post("/password-resets", Map.of("email", MIA_EMAIL)).has(202);
        assertThat(emailsTo(MIA_EMAIL)).hasSize(1).first().asString().containsPattern("token=[0-9a-f]{32}");
    }

    @Test
    void askingToResetAnUnknownEmailAnswersTheSameAsAKnownOne() {
        var known = post("/password-resets", Map.of("email", MIA_EMAIL));
        var unknown = post("/password-resets", Map.of("email", "nobody@example.com")).has(202);
        assertThat(unknown.body()).isEqualTo(known.body());
        assertThat(emailsTo("nobody@example.com")).isEmpty();
    }

    @Test
    void askingWithoutAnEmailIsRejectedWith400() {
        post("/password-resets", Map.of()).has(400);
    }

    @Test
    void aResetLinkSetsANewPassword() {
        setPassword(resetToken(MIA_EMAIL), "a-brand-new-one").has(204);
        signIn("a-brand-new-one").has(200);
        signIn("mia-password-1").has(401);
    }

    @Test
    void aResetLinkWorksOnlyOnce() {
        String token = resetToken(MIA_EMAIL);
        setPassword(token, "first-new-password").has(204);
        setPassword(token, "second-new-password").has(400);
        signIn("first-new-password").has(200);
    }

    @Test
    void aResetLinkStillWorksJustBefore30MinutesHavePassed() {
        String token = resetToken(MIA_EMAIL);
        clock.advance(Duration.ofMinutes(29));
        setPassword(token, "a-brand-new-one").has(204);
    }

    @Test
    void aResetLinkStopsWorkingAfter30Minutes() {
        String token = resetToken(MIA_EMAIL);
        clock.advance(Duration.ofMinutes(31));
        setPassword(token, "a-brand-new-one").has(400);
        signIn("mia-password-1").has(200);
    }

    @Test
    void askingForANewLinkMakesTheEarlierOneStopWorking() {
        String first = resetToken(MIA_EMAIL);
        resetToken(MIA_EMAIL);
        setPassword(first, "a-brand-new-one").has(400);
    }

    @Test
    void theNewestLinkWorksAfterAskingTwice() {
        resetToken(MIA_EMAIL);
        setPassword(resetToken(MIA_EMAIL), "a-brand-new-one").has(204);
    }

    @Test
    void aNewPasswordShorterThan8CharactersIsRejected() {
        setPassword(resetToken(MIA_EMAIL), "short").has(400);
        signIn("mia-password-1").has(200);
    }

    @Test
    void anUnknownResetLinkIsRejectedWith400() {
        setPassword("0123456789abcdef0123456789abcdef", "a-brand-new-one").has(400);
    }
}
