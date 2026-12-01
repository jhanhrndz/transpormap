package com.jhandev.transpormap.moderation;

import java.sql.SQLException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;

/** Applies the approved moderation-record retention period. */
public final class ModerationRetentionService {
    private static final Logger LOGGER = LoggerFactory.getLogger(ModerationRetentionService.class);
    private final ModerationService moderation;
    private final Clock clock;
    private final Duration retention;

    public ModerationRetentionService(ModerationService moderation, Clock clock, Duration retention) {
        if (retention == null || retention.isZero() || retention.isNegative() || retention.compareTo(Duration.ofDays(3650)) > 0) {
            throw new IllegalArgumentException("El periodo de retención debe estar entre 1 y 3650 días.");
        }
        this.moderation = moderation;
        this.clock = clock;
        this.retention = retention;
    }

    public Result purgeExpiredRecords() throws SQLException {
        Instant cutoff = clock.instant().minus(retention);
        var deleted = moderation.purgeResolvedBefore(cutoff);
        return new Result(cutoff, deleted.reportsDeleted(), deleted.decisionsDeleted());
    }

    @Scheduled(cron = "${transpormap.moderation.retention-cron:0 0 3 * * *}", zone = "UTC")
    public void scheduledCleanup() {
        try {
            Result result = purgeExpiredRecords();
            if (result.reportsDeleted() > 0 || result.decisionsDeleted() > 0) {
                LOGGER.info("Purged expired moderation records: reports={}, decisions={}",
                        result.reportsDeleted(), result.decisionsDeleted());
            }
        } catch (SQLException exception) {
            LOGGER.warn("Moderation retention cleanup failed; it will be retried on the next schedule", exception);
        }
    }

    public record Result(Instant cutoff, int reportsDeleted, int decisionsDeleted) {}
}
