package com.jhandev.transpormap.moderation.persistence;

import com.jhandev.transpormap.moderation.ModerationRepository;
import com.jhandev.transpormap.moderation.ModerationRules;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import javax.sql.DataSource;

public final class JdbcModerationRepository implements ModerationRepository {
    private static final int MAX_REPORTS_PER_HOUR = 5;
    private static final long MODERATION_LOCK_KEY = 0x54524D4F444552L;

    private final DataSource dataSource;

    public JdbcModerationRepository(DataSource dataSource) {
        this.dataSource = dataSource;
    }

    @Override
    public Optional<ModerationRules.Target> findTarget(ModerationRules.TargetType type, UUID targetId)
            throws SQLException {
        try (var connection = dataSource.getConnection()) {
            return findTarget(connection, type, targetId);
        }
    }

    @Override
    public ReportReceipt saveReport(ModerationRules.AbuseReport report) throws SQLException {
        try (var connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            try {
                requireActiveAccount(connection, report.reporterId());
                var currentTarget = findTarget(connection, report.target().type(), report.target().id())
                        .orElseThrow(ModerationRepository.Conflict::new);
                if (!currentTarget.equals(report.target())) throw new ModerationRepository.Conflict();

                UUID existing = findDuplicateReport(connection, report);
                if (existing != null) {
                    connection.commit();
                    return new ReportReceipt(existing, false);
                }
                if (recentReportCount(connection, report.reporterId(), report.createdAt()) >= MAX_REPORTS_PER_HOUR) {
                    throw new ModerationRepository.RateLimited();
                }

                UUID id = UUID.randomUUID();
                try (var statement = connection.prepareStatement("""
                        INSERT INTO transpormap_private.tm_abuse_report
                            (id, reporter_id, target_type, target_id, reason, status, created_at)
                        VALUES (?, ?, ?, ?, ?, 'open', ?)
                        """)) {
                    statement.setObject(1, id);
                    statement.setObject(2, report.reporterId());
                    statement.setString(3, typeName(report.target().type()));
                    statement.setObject(4, report.target().id());
                    statement.setString(5, report.reason());
                    statement.setObject(6, utc(report.createdAt()));
                    statement.executeUpdate();
                }
                connection.commit();
                return new ReportReceipt(id, true);
            } catch (SQLException | RuntimeException exception) {
                connection.rollback();
                throw exception;
            }
        }
    }

    @Override
    public List<ReportRecord> listOpenReports(int limit) throws SQLException {
        if (limit < 1 || limit > 100) throw new IllegalArgumentException("Límite inválido");
        try (var connection = dataSource.getConnection();
             var statement = connection.prepareStatement(reportSelect() + " WHERE r.status='open' ORDER BY r.created_at, r.id LIMIT ?")) {
            statement.setInt(1, limit);
            try (var result = statement.executeQuery()) {
                List<ReportRecord> reports = new ArrayList<>();
                while (result.next()) reports.add(readReport(result));
                return List.copyOf(reports);
            }
        }
    }

    @Override
    public List<DecisionRecord> listDecisions(int limit) throws SQLException {
        if (limit < 1 || limit > 100) throw new IllegalArgumentException("Límite inválido");
        try (var connection = dataSource.getConnection(); var statement = connection.prepareStatement("""
                SELECT id,report_id,moderator_id,target_type,target_id,action,reason,created_at
                FROM transpormap_private.tm_moderation_decision
                ORDER BY created_at DESC, id DESC LIMIT ?
                """)) {
            statement.setInt(1, limit);
            try (var result = statement.executeQuery()) {
                List<DecisionRecord> decisions = new ArrayList<>();
                while (result.next()) {
                    var targetType = targetType(result.getString("target_type"));
                    decisions.add(new DecisionRecord(result.getObject("id", UUID.class),
                            result.getObject("report_id", UUID.class), result.getObject("moderator_id", UUID.class),
                            targetType, result.getObject("target_id", UUID.class),
                            ModerationRules.Action.valueOf(result.getString("action").toUpperCase(Locale.ROOT)),
                            result.getString("reason"), result.getObject("created_at", OffsetDateTime.class).toInstant()));
                }
                return List.copyOf(decisions);
            }
        }
    }

    @Override
    public Optional<ReportRecord> findOpenReport(UUID reportId) throws SQLException {
        try (var connection = dataSource.getConnection();
             var statement = connection.prepareStatement(reportSelect() + " WHERE r.status='open' AND r.id=?")) {
            statement.setObject(1, reportId);
            try (var result = statement.executeQuery()) {
                return result.next() ? Optional.of(readReport(result)) : Optional.empty();
            }
        }
    }

    @Override
    public void recordDecision(UUID reportId, ModerationRules.Decision decision) throws SQLException {
        try (var connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            try {
                try (var lock = connection.prepareStatement("SELECT pg_advisory_xact_lock(?)")) {
                    lock.setLong(1, MODERATION_LOCK_KEY);
                    lock.execute();
                }
                requireAdministrator(connection, decision.moderatorId());
                var currentTarget = findTarget(connection, decision.target().type(), decision.target().id())
                        .orElseThrow(ModerationRepository.Conflict::new);
                if (!currentTarget.equals(decision.target())) throw new ModerationRepository.Conflict();
                if (reportId != null) requireOpenReportMatches(connection, reportId, decision.target(), decision.action());

                applyAction(connection, decision);
                try (var statement = connection.prepareStatement("""
                        INSERT INTO transpormap_private.tm_moderation_decision
                            (id, report_id, moderator_id, target_type, target_id, action, reason, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                        """)) {
                    statement.setObject(1, UUID.randomUUID());
                    statement.setObject(2, reportId);
                    statement.setObject(3, decision.moderatorId());
                    statement.setString(4, typeName(decision.target().type()));
                    statement.setObject(5, decision.target().id());
                    statement.setString(6, decision.action().name().toLowerCase(Locale.ROOT));
                    statement.setString(7, decision.reason());
                    statement.setObject(8, utc(decision.createdAt()));
                    statement.executeUpdate();
                }
                if (reportId != null) {
                    try (var statement = connection.prepareStatement(
                            "UPDATE transpormap_private.tm_abuse_report SET status='actioned',resolved_at=? WHERE id=? AND status='open'")) {
                        statement.setObject(1, utc(decision.createdAt()));
                        statement.setObject(2, reportId);
                        if (statement.executeUpdate() != 1) throw new ModerationRepository.Conflict();
                    }
                }
                connection.commit();
            } catch (SQLException | RuntimeException exception) {
                connection.rollback();
                throw exception;
            }
        }
    }

    @Override
    public PurgeResult purgeResolvedBefore(Instant cutoff) throws SQLException {
        try (var connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            try {
                try (var lock = connection.prepareStatement("SELECT pg_advisory_xact_lock(?)")) {
                    lock.setLong(1, MODERATION_LOCK_KEY);
                    lock.execute();
                }
                int reportsDeleted;
                try (var statement = connection.prepareStatement("""
                        DELETE FROM transpormap_private.tm_abuse_report
                        WHERE status='actioned' AND resolved_at < ?
                        """)) {
                    statement.setObject(1, utc(cutoff));
                    reportsDeleted = statement.executeUpdate();
                }
                int decisionsDeleted;
                try (var statement = connection.prepareStatement("""
                        DELETE FROM transpormap_private.tm_moderation_decision WHERE created_at < ?
                        """)) {
                    statement.setObject(1, utc(cutoff));
                    decisionsDeleted = statement.executeUpdate();
                }
                connection.commit();
                return new PurgeResult(reportsDeleted, decisionsDeleted);
            } catch (SQLException | RuntimeException exception) {
                connection.rollback();
                throw exception;
            }
        }
    }

    private static String reportSelect() {
        return """
                SELECT r.id,r.reporter_id,r.target_type,r.target_id,r.reason,r.created_at,
                       CASE WHEN r.target_type='alert' THEN a.author_id ELSE u.id END AS owner_id
                FROM transpormap_private.tm_abuse_report r
                LEFT JOIN transpormap_private.tm_alert a ON r.target_type='alert' AND a.id=r.target_id
                LEFT JOIN transpormap_private.tm_account u ON r.target_type='account' AND u.id=r.target_id
                """;
    }

    private static ReportRecord readReport(ResultSet result) throws SQLException {
        var type = targetType(result.getString("target_type"));
        var target = new ModerationRules.Target(type, result.getObject("target_id", UUID.class),
                result.getObject("owner_id", UUID.class));
        return new ReportRecord(result.getObject("id", UUID.class), result.getObject("reporter_id", UUID.class),
                target, result.getString("reason"), result.getObject("created_at", OffsetDateTime.class).toInstant());
    }

    private static Optional<ModerationRules.Target> findTarget(Connection connection, ModerationRules.TargetType type,
            UUID targetId) throws SQLException {
        String sql = switch (type) {
            case ALERT -> "SELECT author_id FROM transpormap_private.tm_alert WHERE id=?";
            case ACCOUNT -> "SELECT id FROM transpormap_private.tm_account WHERE id=?";
        };
        try (var statement = connection.prepareStatement(sql)) {
            statement.setObject(1, targetId);
            try (var result = statement.executeQuery()) {
                return result.next() ? Optional.of(new ModerationRules.Target(type, targetId,
                        result.getObject(1, UUID.class))) : Optional.empty();
            }
        }
    }

    private static UUID findDuplicateReport(Connection connection, ModerationRules.AbuseReport report)
            throws SQLException {
        try (var statement = connection.prepareStatement("""
                SELECT id FROM transpormap_private.tm_abuse_report
                WHERE reporter_id=? AND target_type=? AND target_id=?
                """)) {
            statement.setObject(1, report.reporterId());
            statement.setString(2, typeName(report.target().type()));
            statement.setObject(3, report.target().id());
            try (var result = statement.executeQuery()) {
                return result.next() ? result.getObject(1, UUID.class) : null;
            }
        }
    }

    private static long recentReportCount(Connection connection, UUID reporterId, Instant now) throws SQLException {
        try (var statement = connection.prepareStatement("""
                SELECT count(*) FROM transpormap_private.tm_abuse_report
                WHERE reporter_id=? AND created_at > ?
                """)) {
            statement.setObject(1, reporterId);
            statement.setObject(2, utc(now.minusSeconds(3600)));
            try (var result = statement.executeQuery()) {
                result.next();
                return result.getLong(1);
            }
        }
    }

    private static void requireActiveAccount(Connection connection, UUID accountId) throws SQLException {
        try (var statement = connection.prepareStatement("""
                SELECT id FROM transpormap_private.tm_account WHERE id=? AND state='ACTIVE' FOR UPDATE
                """)) {
            statement.setObject(1, accountId);
            try (var result = statement.executeQuery()) {
                if (!result.next()) throw new ModerationRepository.Forbidden();
            }
        }
    }

    private static void requireAdministrator(Connection connection, UUID accountId) throws SQLException {
        try (var statement = connection.prepareStatement("""
                SELECT id FROM transpormap_private.tm_account
                WHERE id=? AND state='ACTIVE' AND role='ADMIN' FOR UPDATE
                """)) {
            statement.setObject(1, accountId);
            try (var result = statement.executeQuery()) {
                if (!result.next()) throw new ModerationRepository.Forbidden();
            }
        }
    }

    private static void requireOpenReportMatches(Connection connection, UUID reportId,
            ModerationRules.Target target, ModerationRules.Action action) throws SQLException {
        try (var statement = connection.prepareStatement("""
                SELECT r.target_type,r.target_id,a.author_id
                FROM transpormap_private.tm_abuse_report r
                LEFT JOIN transpormap_private.tm_alert a ON r.target_type='alert' AND a.id=r.target_id
                WHERE r.id=? AND r.status='open' FOR UPDATE OF r
                """)) {
            statement.setObject(1, reportId);
            try (var result = statement.executeQuery()) {
                if (!result.next()) throw new ModerationRepository.Conflict();
                boolean sameTarget = typeName(target.type()).equals(result.getString(1))
                        && target.id().equals(result.getObject(2, UUID.class));
                boolean reportedAlertAuthor = action == ModerationRules.Action.SUSPEND
                        && target.type() == ModerationRules.TargetType.ACCOUNT
                        && "alert".equals(result.getString(1))
                        && target.id().equals(result.getObject(3, UUID.class));
                if (!sameTarget && !reportedAlertAuthor) {
                    throw new ModerationRepository.Conflict();
                }
            }
        }
    }

    private static void applyAction(Connection connection, ModerationRules.Decision decision) throws SQLException {
        String sql;
        switch (decision.action()) {
            case HIDE -> sql = "UPDATE transpormap_private.tm_alert SET removed_at=? WHERE id=? AND removed_at IS NULL";
            case RESTORE -> sql = "UPDATE transpormap_private.tm_alert SET removed_at=NULL WHERE id=? AND removed_at IS NOT NULL";
            case SUSPEND -> {
                if (decision.moderatorId().equals(decision.target().id())) throw new ModerationRepository.Conflict();
                if (decision.target().ownerId().equals(decision.moderatorId())) throw new ModerationRepository.Conflict();
                ensureAnotherActiveAdministrator(connection, decision.target().id());
                sql = "UPDATE transpormap_private.tm_account SET state='SUSPENDED', version=version+1 WHERE id=? AND state='ACTIVE'";
            }
            case REACTIVATE -> sql = "UPDATE transpormap_private.tm_account SET state='ACTIVE', version=version+1 WHERE id=? AND state='SUSPENDED'";
            default -> throw new IllegalArgumentException("Acción de moderación inválida");
        }
        try (var statement = connection.prepareStatement(sql)) {
            int index = 1;
            if (decision.action() == ModerationRules.Action.HIDE) statement.setObject(index++, utc(decision.createdAt()));
            statement.setObject(index, decision.target().id());
            if (statement.executeUpdate() != 1) throw new ModerationRepository.Conflict();
        }
    }

    private static void ensureAnotherActiveAdministrator(Connection connection, UUID targetId) throws SQLException {
        try (var statement = connection.prepareStatement("""
                SELECT count(*) FROM transpormap_private.tm_account
                WHERE state='ACTIVE' AND role='ADMIN' AND id<>?
                """)) {
            statement.setObject(1, targetId);
            try (var result = statement.executeQuery()) {
                result.next();
                if (result.getLong(1) == 0) throw new ModerationRepository.Conflict();
            }
        }
    }

    private static String typeName(ModerationRules.TargetType type) {
        return type.name().toLowerCase(Locale.ROOT);
    }

    private static ModerationRules.TargetType targetType(String value) {
        return ModerationRules.TargetType.valueOf(value.toUpperCase(Locale.ROOT));
    }

    private static OffsetDateTime utc(Instant value) {
        return value.atOffset(ZoneOffset.UTC);
    }
}
