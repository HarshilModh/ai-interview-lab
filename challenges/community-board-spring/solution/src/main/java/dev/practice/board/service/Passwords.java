package dev.practice.board.service;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HexFormat;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

/** Hashes passwords, and the tokens in reset links. */
final class Passwords {
    // A low count keeps the tests fast; a real deployment would use a far higher one.
    private static final int ITERATIONS = 1_000;
    private static final int HASH_BITS = 256;

    private static final SecureRandom RANDOM = new SecureRandom();

    private Passwords() {}

    static String hash(String password, String salt) {
        try {
            var spec = new PBEKeySpec(
                password.toCharArray(), salt.getBytes(StandardCharsets.UTF_8), ITERATIONS, HASH_BITS);
            var factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256");
            return HexFormat.of().formatHex(factory.generateSecret(spec).getEncoded());
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("Passwords cannot be hashed", e);
        }
    }

    static boolean matches(String password, String hash, String salt) {
        // An empty password cannot be hashed, and is nobody's password.
        if (password.isEmpty()) return false;
        return MessageDigest.isEqual(hash(password, salt).getBytes(), hash.getBytes());
    }

    /** 32 random hexadecimal digits, for a salt or for the token in a link. */
    static String random() {
        byte[] bytes = new byte[16];
        RANDOM.nextBytes(bytes);
        return HexFormat.of().formatHex(bytes);
    }

    /** What is stored instead of a token. */
    static String hashToken(String token) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("Tokens cannot be hashed", e);
        }
    }
}
