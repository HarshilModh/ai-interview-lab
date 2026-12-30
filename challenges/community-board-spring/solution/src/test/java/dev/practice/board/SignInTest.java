package dev.practice.board;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.Test;

class SignInTest extends ApiTest {
    private Answer signIn(String email, String password) {
        return post("/sessions", Map.of("email", email, "password", password));
    }

    @Test
    void theRightEmailAndPasswordSignYouIn() {
        var session = signIn("mia@example.com", "mia-password-1").has(200).body();
        assertThat(session.path("userId").asLong()).isEqualTo(MIA);
        assertThat(session.path("name").asString()).isEqualTo("Mia");
        assertThat(session.path("role").asString()).isEqualTo("member");
    }

    @Test
    void theEmailIsMatchedWithoutRegardToCase() {
        signIn("Mia@Example.com", "mia-password-1").has(200);
    }

    @Test
    void aWrongPasswordIsRejectedWith401() {
        signIn("mia@example.com", "guess").has(401);
    }

    @Test
    void anUnknownEmailIsRejectedWith401() {
        signIn("nobody@example.com", "mia-password-1").has(401);
    }

    @Test
    void boardRequestsWithoutAUserAreRejectedWith401() {
        get("/posts", null).has(401);
    }
}
