package com.jhandev.transpormap.identity.session;

import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

class SessionAttemptLimiterTest {
    @ParameterizedTest
    @EnumSource(value = SessionAttemptLimiter.Operation.class, names = {"LOGIN", "REFRESH"})
    void blocksTheThirteenthAttemptForTheSameKey(SessionAttemptLimiter.Operation operation) {
        var limiter = new SessionAttemptLimiter(Clock.fixed(Instant.parse("2026-11-25T14:00:00Z"), ZoneOffset.UTC));
        for (int attempt = 0; attempt < 12; attempt++) {
            limiter.acquire(operation, "first-key");
        }
        assertThatThrownBy(() -> limiter.acquire(operation, "first-key"))
                .isInstanceOf(SessionAttemptLimiter.LimitExceeded.class);
        limiter.acquire(operation, "another-key");
    }
}
