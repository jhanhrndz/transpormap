package com.jhandev.transpormap.identity.session;

import java.time.Clock;
import java.util.HashMap;
import java.util.Map;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "transpormap.auth.local.enabled", havingValue = "true")
class SessionAttemptLimiter {
    enum Operation {
        LOGIN(120, 12), REFRESH(240, 12), REGISTER(30, 6);

        final int globalLimit;
        final int keyLimit;

        Operation(int globalLimit, int keyLimit) {
            this.globalLimit = globalLimit;
            this.keyLimit = keyLimit;
        }
    }

    private final Map<Operation, Integer> totals = new HashMap<>();
    private final Map<AttemptKey, Integer> attempts = new HashMap<>();
    private final Clock clock;
    private long currentMinute = -1;

    SessionAttemptLimiter() {
        this(Clock.systemUTC());
    }

    SessionAttemptLimiter(Clock clock) {
        this.clock = clock;
    }

    synchronized void acquire(Operation operation, String key) {
        long minute = clock.instant().getEpochSecond() / 60;
        if (minute != currentMinute) {
            currentMinute = minute;
            totals.clear();
            attempts.clear();
        }
        var attempt = new AttemptKey(operation, key);
        int total = totals.getOrDefault(operation, 0);
        int count = attempts.getOrDefault(attempt, 0);
        if (total >= operation.globalLimit || count >= operation.keyLimit) {
            throw new LimitExceeded();
        }
        totals.put(operation, total + 1);
        attempts.put(attempt, count + 1);
    }

    private record AttemptKey(Operation operation, String key) {}
    static class LimitExceeded extends RuntimeException {}
}
