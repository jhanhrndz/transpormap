package com.jhandev.transpormap.moderation;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.verify;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import org.junit.jupiter.api.Test;

class ModerationRetentionServiceTest {
    @Test
    void usesTheApprovedRetentionPeriodFromResolutionTime() throws Exception {
        var repository = org.mockito.Mockito.mock(ModerationRepository.class);
        var clock = Clock.fixed(Instant.parse("2026-11-24T12:00:00Z"), ZoneOffset.UTC);
        var moderation = new ModerationService(org.mockito.Mockito.mock(AccountRepository.class), repository, clock);
        var service = new ModerationRetentionService(moderation, clock, Duration.ofDays(180));
        org.mockito.Mockito.when(repository.purgeResolvedBefore(org.mockito.ArgumentMatchers.any()))
                .thenReturn(new ModerationRepository.PurgeResult(2, 3));

        var result = service.purgeExpiredRecords();

        assertEquals(Instant.parse("2026-05-28T12:00:00Z"), result.cutoff());
        verify(repository).purgeResolvedBefore(result.cutoff());
    }

    @Test
    void rejectsInvalidRetentionPeriods() {
        var repository = org.mockito.Mockito.mock(ModerationRepository.class);
        var clock = Clock.systemUTC();
        var moderation = new ModerationService(org.mockito.Mockito.mock(AccountRepository.class), repository, clock);
        org.junit.jupiter.api.Assertions.assertThrows(IllegalArgumentException.class,
                () -> new ModerationRetentionService(moderation, clock, Duration.ZERO));
        org.junit.jupiter.api.Assertions.assertThrows(IllegalArgumentException.class,
                () -> new ModerationRetentionService(moderation, clock, Duration.ofDays(3660)));
    }
}
