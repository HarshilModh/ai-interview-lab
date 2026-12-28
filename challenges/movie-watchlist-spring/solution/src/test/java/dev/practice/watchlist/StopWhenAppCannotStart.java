package dev.practice.watchlist;

import org.springframework.context.ApplicationContext;
import org.springframework.test.context.ApplicationContextFailureProcessor;

/**
 * When the application cannot start, no test can say anything. "Run tests" then shows why
 * once and stops, instead of reporting every test as failed. "mvn test" works as usual.
 */
public class StopWhenAppCannotStart implements ApplicationContextFailureProcessor {
    @Override
    public void processLoadFailure(ApplicationContext context, Throwable exception) {
        if (!Boolean.getBoolean("stop-when-app-cannot-start")) return;
        System.err.println("\nThe application could not start, so no test ran:");
        for (Throwable t = exception; t != null; t = t.getCause()) {
            System.err.println("\n" + t.getClass().getSimpleName() + ": " + t.getMessage());
        }
        System.err.flush();
        Runtime.getRuntime().halt(1);
    }
}
