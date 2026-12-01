package com.jhandev.transpormap.identity.session;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import org.junit.jupiter.api.Test;

class RefreshTokenTest {
    @Test
    void opaqueTokensDifferAndOnlyTheirStableDigestIsStored() {
        String first = RefreshToken.generate();
        assertThat(first).matches("[A-Za-z0-9_-]{43}").isNotEqualTo(RefreshToken.generate());
        assertThat(RefreshToken.digest(first)).matches("[0-9a-f]{64}").isEqualTo(RefreshToken.digest(first));
    }

    @Test
    void malformedTokensAreRejectedBeforePersistence() {
        assertThat(RefreshToken.digest(null)).isNull();
        assertThat(RefreshToken.digest("a".repeat(128))).isNull();
        assertThat(RefreshToken.digest("a".repeat(42) + "+")).isNull();
    }

    @Test
    void inactivityExpiresAfterOneDayAndNeverExtendsPastTheAbsoluteDeadline() {
        Instant now = Instant.parse("2026-11-25T12:00:00Z");
        Instant absolute = Instant.parse("2026-11-26T16:00:00Z");
        assertThat(RefreshToken.expiresAt(now, absolute)).isEqualTo(Instant.parse("2026-11-26T12:00:00Z"));
        assertThat(RefreshToken.expiresAt(now.plusSeconds(36_000), absolute)).isEqualTo(absolute);
    }
}
