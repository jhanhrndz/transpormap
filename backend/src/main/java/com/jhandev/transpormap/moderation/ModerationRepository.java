package com.jhandev.transpormap.moderation;

import java.sql.SQLException;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ModerationRepository {
    final class Conflict extends RuntimeException {
        private final String code;
        private final String currentState;

        public Conflict() {
            this("MODERATION_TARGET_CHANGED", "El objetivo cambió. Actualiza la consulta antes de continuar.", null);
        }

        public Conflict(String code, String detail, String currentState) {
            super(detail);
            this.code = code;
            this.currentState = currentState;
        }

        public String code() { return code; }
        public String currentState() { return currentState; }
    }
    final class RateLimited extends RuntimeException {}
    final class Forbidden extends RuntimeException {}
    final class NotFound extends RuntimeException {}
    record ReportReceipt(UUID id, boolean created) {}
    record ReportRecord(UUID id, UUID reporterId, ModerationRules.Target target, String reason, Instant createdAt) {}
    record DecisionRecord(UUID id, UUID reportId, UUID moderatorId, ModerationRules.TargetType targetType,
            UUID targetId, ModerationRules.Action action, String reason, Instant createdAt) {}
    record QueueReport(UUID id, UUID reporterId, String reporterAlias, ModerationRules.Target target,
            String targetLabel, String reason, Instant createdAt, String status) {}
    record ReportOwner(UUID id, String alias, String role, String state) {}
    record QueueRow(QueueReport report, ReportOwner owner, boolean hidden, boolean targetPresent) {}
    record Resolution(UUID id, UUID reportId, UUID moderatorId, String moderatorAlias,
            ModerationRules.TargetType targetType, UUID targetId, ModerationRules.Action action,
            String reason, Instant createdAt) {}
    record QueueResult(List<QueueReport> items, long total) {}
    record DecisionSummary(UUID id, ModerationRules.Action action, String reason, String moderatorAlias,
            Instant createdAt) {}
    record HiddenAlert(UUID id, String title, String category, String placeReference, String authorAlias,
            Instant hiddenAt, DecisionSummary latestDecision, UUID reversalDecisionId) {}
    record SuspendedAccount(UUID id, String alias, String email, Instant suspendedAt,
            DecisionSummary latestDecision, UUID reversalDecisionId) {}
    record HistoryEntry(UUID id, UUID reportId, UUID moderatorId, String moderatorAlias,
            ModerationRules.TargetType targetType, UUID targetId, String targetLabel, ModerationRules.Action action,
            String reason, Instant createdAt, DecisionSummary reverses, boolean reverted, boolean reversible) {}
    record RegistryResult<T>(List<T> items, long total) {}
    record Indicators(long openReports, long resolvedReports, long hiddenAlerts, long suspendedAccounts) {}

    Optional<ModerationRules.Target> findTarget(ModerationRules.TargetType type, UUID targetId) throws SQLException;
    ReportReceipt saveReport(ModerationRules.AbuseReport report) throws SQLException;
    List<ReportRecord> listOpenReports(int limit) throws SQLException;
    QueueResult listQueue(boolean resolved, String search, Instant after, UUID afterId, int limit);
    Optional<QueueRow> findQueueReport(UUID id);
    Optional<Resolution> findResolution(UUID reportId);
    List<DecisionRecord> listDecisions(int limit) throws SQLException;
    void recordDecision(UUID reportId, ModerationRules.Decision decision) throws SQLException;
    RegistryResult<HiddenAlert> listHiddenAlerts(String search, Instant before, UUID beforeId, int limit);
    RegistryResult<SuspendedAccount> listSuspendedAccounts(String search, Instant before, UUID beforeId, int limit);
    RegistryResult<HistoryEntry> listHistory(String search, Instant before, UUID beforeId, int limit);
    Indicators indicators();
    void reverseDecision(UUID moderatorId, UUID originalDecisionId, String reason, Instant occurredAt);
}
