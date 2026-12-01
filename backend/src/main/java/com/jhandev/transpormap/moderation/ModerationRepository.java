package com.jhandev.transpormap.moderation;

import java.sql.SQLException;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ModerationRepository {
    final class Conflict extends RuntimeException {}
    final class RateLimited extends RuntimeException {}
    final class Forbidden extends RuntimeException {}
    record ReportReceipt(UUID id, boolean created) {}
    record ReportRecord(UUID id, UUID reporterId, ModerationRules.Target target, String reason, Instant createdAt) {}
    record DecisionRecord(UUID id, UUID reportId, UUID moderatorId, ModerationRules.TargetType targetType,
            UUID targetId, ModerationRules.Action action, String reason, Instant createdAt) {}
    record PurgeResult(int reportsDeleted, int decisionsDeleted) {}

    Optional<ModerationRules.Target> findTarget(ModerationRules.TargetType type, UUID targetId) throws SQLException;
    ReportReceipt saveReport(ModerationRules.AbuseReport report) throws SQLException;
    List<ReportRecord> listOpenReports(int limit) throws SQLException;
    List<DecisionRecord> listDecisions(int limit) throws SQLException;
    Optional<ReportRecord> findOpenReport(UUID reportId) throws SQLException;
    void recordDecision(UUID reportId, ModerationRules.Decision decision) throws SQLException;
    PurgeResult purgeResolvedBefore(Instant cutoff) throws SQLException;
}
