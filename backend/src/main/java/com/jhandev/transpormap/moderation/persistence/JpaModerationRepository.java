package com.jhandev.transpormap.moderation.persistence;

import com.jhandev.transpormap.alert.persistence.AlertRepository;
import com.jhandev.transpormap.identity.AccountSuspended;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import com.jhandev.transpormap.identity.persistence.AccountRepository.ModerationAccount;
import com.jhandev.transpormap.moderation.ModerationRepository;
import com.jhandev.transpormap.moderation.ModerationRules;
import com.jhandev.transpormap.moderation.ModerationRules.Action;
import com.jhandev.transpormap.moderation.ModerationRules.Target;
import com.jhandev.transpormap.moderation.ModerationRules.TargetType;
import jakarta.persistence.EntityManager;
import jakarta.persistence.Tuple;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
@Transactional
@ConditionalOnProperty(name = "transpormap.api.enabled", havingValue = "true")
class JpaModerationRepository implements ModerationRepository {
    private static final int MAX_REPORTS_PER_HOUR = 5;
    private static final String QUEUE_JOIN = """
            from AbuseReportEntity r join AccountEntity reporter on reporter.id = r.reporterId
            left join AlertEntity alert on r.targetType = 'alert' and alert.id = r.targetId
            left join AccountEntity owner on owner.id = case when r.targetType = 'alert' then alert.authorId else r.targetId end
            left join LocalCredentialEntity ownerCredential on ownerCredential.accountId = owner.id
            left join LocalCredentialEntity reporterCredential on reporterCredential.accountId = reporter.id
            """;
    private static final String QUEUE_FIELDS = """
            select r.id as reportId, r.reporterId as reporterId, reporter.alias as reporterAlias,
                   r.targetType as targetType, r.targetId as targetId, r.reason as reason,
                   r.createdAt as createdAt, r.status as status, owner.id as ownerId,
                   owner.alias as ownerAlias, owner.role as ownerRole, owner.state as ownerState,
                   case when r.targetType = 'alert' then alert.title else owner.alias end as targetLabel,
                   alert.removedAt as hiddenAt, alert.id as alertId
            """;
    private static final String LATEST = """
             and d.action <> 'dismiss' and not exists (
                 select 1 from ModerationDecisionEntity newer
                 where newer.targetType = d.targetType and newer.targetId = d.targetId
                   and newer.action <> 'dismiss' and newer.auditOrder > d.auditOrder)
            """;
    private final EntityManager entityManager;
    private final AbuseReportRows reports;
    private final AccountRepository accounts;
    private final AlertRepository alerts;
    private final ApplicationEventPublisher events;

    JpaModerationRepository(EntityManager entityManager, AbuseReportRows reports,
            AccountRepository accounts, AlertRepository alerts, ApplicationEventPublisher events) {
        this.entityManager = entityManager;
        this.reports = reports;
        this.accounts = accounts;
        this.alerts = alerts;
        this.events = events;
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<Target> findTarget(TargetType type, UUID targetId) {
        String hql = switch (type) {
            case ALERT -> "select a.authorId from AlertEntity a where a.id = :id";
            case ACCOUNT -> "select a.id from AccountEntity a where a.id = :id";
        };
        UUID ownerId = entityManager.createQuery(hql, UUID.class).setParameter("id", targetId).getSingleResultOrNull();
        return Optional.ofNullable(ownerId).map(owner -> new Target(type, targetId, owner));
    }

    @Override
    public ReportReceipt saveReport(ModerationRules.AbuseReport report) {
        var reporter = accounts.lockForModeration(report.reporterId()).filter(ModerationAccount::active)
                .orElseThrow(Forbidden::new);
        var target = report.target();
        if (findTarget(target.type(), target.id()).filter(target::equals).isEmpty()) throw new Conflict();

        String type = stored(target.type());
        var duplicate = reports.duplicateId(report.reporterId(), type, target.id());
        if (duplicate.isPresent()) return new ReportReceipt(duplicate.get(), false);
        if (target.type() == TargetType.ALERT && !"ADMIN".equals(reporter.role())) {
            var alert = alerts.lockForModeration(target.id()).orElseThrow(NotFound::new);
            if (alert.hiddenAt() != null) throw new NotFound();
        }
        if (reports.countByReporterIdAndCreatedAtAfter(report.reporterId(), report.createdAt().minusSeconds(3600))
                >= MAX_REPORTS_PER_HOUR) throw new RateLimited();

        var row = new AbuseReportEntity(report, type);
        entityManager.persist(row);
        return new ReportReceipt(row.id, true);
    }

    @Override
    @Transactional(readOnly = true)
    public List<ReportRecord> listOpenReports(int limit) {
        validateLimit(limit);
        return entityManager.createQuery("""
                select r.id as reportId, r.reporterId as reporterId, r.targetType as targetType,
                       r.targetId as targetId, r.reason as reason, r.createdAt as createdAt,
                       case when r.targetType = 'alert' then a.authorId else u.id end as ownerId
                from AbuseReportEntity r
                left join AlertEntity a on r.targetType = 'alert' and a.id = r.targetId
                left join AccountEntity u on r.targetType = 'account' and u.id = r.targetId
                where r.status = 'open' order by r.createdAt, r.id
                """, Tuple.class).setMaxResults(limit).getResultList().stream()
                .map(row -> new ReportRecord(row.get("reportId", UUID.class), row.get("reporterId", UUID.class),
                        new Target(TargetType.valueOf(upper(row.get("targetType", String.class))),
                                row.get("targetId", UUID.class), row.get("ownerId", UUID.class)),
                        row.get("reason", String.class), row.get("createdAt", Instant.class))).toList();
    }

    @Override
    @Transactional(readOnly = true)
    public QueueResult listQueue(boolean resolved, String search, Instant after, UUID afterId, int limit) {
        boolean searching = !search.isEmpty();
        String scope = resolved ? " where r.status in ('actioned', 'dismissed')" : " where r.status = 'open'";
        if (searching) scope += """
                 and (locate(:search, lower(r.reason)) > 0
                    or locate(:search, lower(reporter.alias)) > 0
                    or locate(:search, lower(owner.alias)) > 0
                    or locate(:search, lower(alert.title)) > 0
                    or locate(:search, lower(ownerCredential.email)) > 0
                    or locate(:search, lower(reporterCredential.email)) > 0)
                """;
        var count = entityManager.createQuery("select count(r)" + QUEUE_JOIN + scope, Long.class);
        String boundary = after == null ? "" : " and (r.createdAt, r.id) " + (resolved ? "<" : ">") + " (:after, :afterId)";
        String order = resolved ? " order by r.createdAt desc, r.id desc" : " order by r.createdAt, r.id";
        var query = entityManager.createQuery(QUEUE_FIELDS + QUEUE_JOIN + scope + boundary + order, Tuple.class);
        if (searching) {
            count.setParameter("search", search);
            query.setParameter("search", search);
        }
        if (after != null) query.setParameter("after", after).setParameter("afterId", afterId);
        return new QueueResult(query.setMaxResults(limit).getResultList().stream()
                .map(JpaModerationRepository::queueRow).map(QueueRow::report).toList(), count.getSingleResult());
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<QueueRow> findQueueReport(UUID id) {
        return Optional.ofNullable(entityManager.createQuery(QUEUE_FIELDS + QUEUE_JOIN + " where r.id = :id", Tuple.class)
                .setParameter("id", id).getSingleResultOrNull()).map(JpaModerationRepository::queueRow);
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<Resolution> findResolution(UUID reportId) {
        return Optional.ofNullable(entityManager.createQuery("""
                select d, moderator.alias from ModerationDecisionEntity d
                join AccountEntity moderator on moderator.id = d.moderatorId where d.reportId = :reportId
                """, Object[].class).setParameter("reportId", reportId).getSingleResultOrNull())
                .map(values -> {
                    var decision = (ModerationDecisionEntity) values[0];
                    return new Resolution(decision.id, decision.reportId, decision.moderatorId, (String) values[1],
                            TargetType.valueOf(upper(decision.targetType)), decision.targetId,
                            Action.valueOf(upper(decision.action)), decision.reason, decision.createdAt);
                });
    }

    private static QueueRow queueRow(Tuple row) {
        var type = TargetType.valueOf(upper(row.get("targetType", String.class)));
        UUID targetId = row.get("targetId", UUID.class);
        UUID ownerId = row.get("ownerId", UUID.class);
        var target = new Target(type, targetId, ownerId == null ? targetId : ownerId);
        String label = row.get("targetLabel", String.class);
        if (label == null) label = type == TargetType.ALERT ? "Alerta no disponible" : "Cuenta no disponible";
        var report = new QueueReport(row.get("reportId", UUID.class), row.get("reporterId", UUID.class),
                row.get("reporterAlias", String.class), target, label,
                row.get("reason", String.class), row.get("createdAt", Instant.class),
                exposedStatus(row.get("status", String.class)));
        var owner = ownerId == null ? null : new ReportOwner(ownerId, row.get("ownerAlias", String.class),
                row.get("ownerRole", String.class), row.get("ownerState", String.class));
        boolean targetPresent = type == TargetType.ALERT ? row.get("alertId", UUID.class) != null : owner != null;
        return new QueueRow(report, owner, row.get("hiddenAt", Instant.class) != null, targetPresent);
    }

    private static String exposedStatus(String state) { return "actioned".equals(state) ? "resolved" : state; }

    @Override
    @Transactional(readOnly = true)
    public List<DecisionRecord> listDecisions(int limit) {
        validateLimit(limit);
        return entityManager.createQuery("""
                from ModerationDecisionEntity order by createdAt desc, id desc
                """, ModerationDecisionEntity.class).setMaxResults(limit).getResultList().stream()
                .map(row -> new DecisionRecord(row.id, row.reportId, row.moderatorId,
                        TargetType.valueOf(upper(row.targetType)), row.targetId, Action.valueOf(upper(row.action)),
                        row.reason, row.createdAt)).toList();
    }

    @Override
    @Transactional(readOnly = true)
    public RegistryResult<HiddenAlert> listHiddenAlerts(String search, Instant before, UUID beforeId, int limit) {
        String from = """
                from AlertEntity a join AccountEntity owner on owner.id = a.authorId
                left join LocalCredentialEntity credential on credential.accountId = owner.id
                left join ModerationDecisionEntity d on d.targetType = 'alert' and d.targetId = a.id
                """ + LATEST + """
                left join AccountEntity moderator on moderator.id = d.moderatorId
                where a.removedAt is not null
                """;
        return registry("select a.id, a.title, a.category, a.placeReference, owner.alias, a.removedAt,"
                + " d, moderator.alias", from, "a.removedAt", "a.id", search, before, beforeId, limit,
                List.of("a.title", "a.placeReference", "owner.alias", "credential.email"),
                row -> new HiddenAlert((UUID) row[0], (String) row[1], (String) row[2], (String) row[3],
                        (String) row[4], (Instant) row[5], summary(row[6], row[7]),
                        reversibleId(row[6], "hide")));
    }

    @Override
    @Transactional(readOnly = true)
    public RegistryResult<SuspendedAccount> listSuspendedAccounts(String search, Instant before, UUID beforeId, int limit) {
        String from = """
                from AccountEntity a left join LocalCredentialEntity credential on credential.accountId = a.id
                left join ModerationDecisionEntity d on d.targetType = 'account' and d.targetId = a.id
                """ + LATEST + """
                left join AccountEntity moderator on moderator.id = d.moderatorId
                where a.state = 'SUSPENDED'
                """;
        return registry("select a.id, a.alias, credential.email, case when d.action = 'suspend' then d.createdAt else null end,"
                + " d, moderator.alias", from,
                "coalesce(case when d.action = 'suspend' then d.createdAt else null end, :epoch)",
                "a.id", search, before, beforeId, limit, List.of("a.alias", "credential.email"),
                row -> new SuspendedAccount((UUID) row[0], (String) row[1], (String) row[2], (Instant) row[3],
                        summary(row[4], row[5]), reversibleId(row[4], "suspend")));
    }

    @Override
    @Transactional(readOnly = true)
    public RegistryResult<HistoryEntry> listHistory(String search, Instant before, UUID beforeId, int limit) {
        String from = """
                from ModerationDecisionEntity d join AccountEntity moderator on moderator.id = d.moderatorId
                left join AlertEntity a on d.targetType = 'alert' and a.id = d.targetId
                left join AccountEntity owner on owner.id = case when d.targetType = 'alert' then a.authorId else d.targetId end
                left join LocalCredentialEntity credential on credential.accountId = owner.id
                left join ModerationDecisionEntity original on original.id = d.reversesDecisionId
                left join AccountEntity originalModerator on originalModerator.id = original.moderatorId
                left join ModerationDecisionEntity reversal on reversal.reversesDecisionId = d.id
                where 1 = 1
                """;
        String select = """
                select d, moderator.alias, case when d.targetType = 'alert' then a.title else owner.alias end,
                       original, originalModerator.alias, reversal.id is not null,
                       (d.reversesDecisionId is null and reversal.id is null and d.action <> 'dismiss' and
                        case d.action
                          when 'hide' then a.removedAt is not null
                          when 'restore' then a.id is not null and a.removedAt is null
                          when 'suspend' then owner.state = 'SUSPENDED'
                          when 'reactivate' then owner.state = 'ACTIVE' and owner.role <> 'ADMIN'
                          else false
                        end and not exists (
                           select 1 from ModerationDecisionEntity newer
                           where newer.targetType = d.targetType and newer.targetId = d.targetId
                             and newer.action <> 'dismiss' and newer.auditOrder > d.auditOrder))
                """;
        return registry(select, from, "d.createdAt", "d.id", search, before, beforeId, limit,
                List.of("d.reason", "moderator.alias", "a.title", "owner.alias", "credential.email"),
                row -> {
                    var d = (ModerationDecisionEntity) row[0];
                    return new HistoryEntry(d.id, d.reportId, d.moderatorId, (String) row[1],
                            TargetType.valueOf(upper(d.targetType)), d.targetId,
                            row[2] == null ? "Objetivo no disponible" : (String) row[2],
                            Action.valueOf(upper(d.action)), d.reason, d.createdAt, summary(row[3], row[4]),
                            Boolean.TRUE.equals(row[5]), Boolean.TRUE.equals(row[6]));
                });
    }

    private <T> RegistryResult<T> registry(String select, String from, String time, String id, String search,
            Instant before, UUID beforeId, int limit, List<String> fields, Function<Object[], T> map) {
        String scope = search.isEmpty() ? from : from + " and (" + String.join(" or ", fields.stream()
                .map(field -> "locate(:search, lower(" + field + ")) > 0").toList()) + ")";
        var count = entityManager.createQuery("select count(*) " + scope, Long.class);
        String boundary = before == null ? "" : " and (" + time + ", " + id + ") < (:before, :beforeId)";
        var query = entityManager.createQuery(select + " " + scope + boundary
                + " order by " + time + " desc, " + id + " desc", Object[].class);
        if (!search.isEmpty()) {
            count.setParameter("search", search);
            query.setParameter("search", search);
        }
        if (time.contains(":epoch")) query.setParameter("epoch", Instant.EPOCH);
        if (before != null) query.setParameter("before", before).setParameter("beforeId", beforeId);
        return new RegistryResult<>(query.setMaxResults(limit).getResultList().stream().map(map).toList(),
                count.getSingleResult());
    }

    private static DecisionSummary summary(Object decision, Object alias) {
        if (decision == null) return null;
        var row = (ModerationDecisionEntity) decision;
        return new DecisionSummary(row.id, Action.valueOf(upper(row.action)), row.reason, (String) alias, row.createdAt);
    }

    private static UUID reversibleId(Object decision, String action) {
        if (decision == null) return null;
        var row = (ModerationDecisionEntity) decision;
        return action.equals(row.action) && row.reversesDecisionId == null ? row.id : null;
    }

    @Override
    @Transactional(readOnly = true)
    public Indicators indicators() {
        var count = entityManager.createQuery("""
                select (select count(*) from AbuseReportEntity r where r.status = 'open'),
                       (select count(*) from AbuseReportEntity r where r.status in ('actioned', 'dismissed')),
                       (select count(*) from AlertEntity a where a.removedAt is not null),
                       (select count(*) from AccountEntity a where a.state = 'SUSPENDED')
                """, Object[].class).getSingleResult();
        return new Indicators((Long) count[0], (Long) count[1], (Long) count[2], (Long) count[3]);
    }

    @Override
    public void reverseDecision(UUID moderatorId, UUID originalDecisionId, String reason, Instant occurredAt) {
        var original = entityManager.find(ModerationDecisionEntity.class, originalDecisionId);
        if (original == null) throw new NotFound();
        var type = TargetType.valueOf(upper(original.targetType));
        var target = findTarget(type, original.targetId).orElseThrow(NotFound::new);
        var account = lockAccounts(moderatorId, target);
        if (type == TargetType.ALERT) alerts.lockForModeration(target.id()).orElseThrow(NotFound::new);
        Action inverse = Action.valueOf(upper(original.action)).inverse();
        if (inverse == null || original.reversesDecisionId != null) {
            throw new Conflict("DECISION_NOT_REVERSIBLE", "Esta decisión no admite una reversión.", null);
        }
        Long reversals = entityManager.createQuery("""
                select count(*) from ModerationDecisionEntity where reversesDecisionId = :id
                """, Long.class).setParameter("id", originalDecisionId).getSingleResult();
        if (reversals > 0) throw new Conflict("DECISION_ALREADY_REVERSED", "Esta decisión ya se revirtió.", null);
        Long latest = entityManager.createQuery("""
                select max(auditOrder) from ModerationDecisionEntity
                where targetType = :type and targetId = :id and action <> 'dismiss'
                """, Long.class).setParameter("type", original.targetType)
                .setParameter("id", original.targetId).getSingleResult();
        if (latest == null || latest != original.auditOrder) {
            throw new Conflict("DECISION_SUPERSEDED", "Otra decisión cambió el estado de este objetivo.", null);
        }
        var action = ModerationRules.decide(moderatorId, "ADMIN", target, inverse, reason, occurredAt);
        if (type == TargetType.ALERT) applyAlertAction(action);
        else applyAccountAction(action, account.orElseThrow(NotFound::new));
        entityManager.persist(new ModerationDecisionEntity(null, action, original.targetType, stored(inverse), originalDecisionId));
    }

    @Override
    public void recordDecision(UUID reportId, ModerationRules.Decision decision) {
        var target = decision.target();
        Optional<ModerationAccount> targetAccount = lockAccounts(decision.moderatorId(), target);
        var report = reportId == null ? null : requireOpenReport(reportId, decision);
        boolean dismiss = decision.action() == Action.DISMISS;
        if (dismiss) {
            if (report == null) throw new IllegalArgumentException("El descarte requiere un reporte");
        } else if (target.type() == TargetType.ALERT) applyAlertAction(decision);
        else applyAccountAction(decision, targetAccount.orElseThrow(Conflict::new));
        entityManager.persist(new ModerationDecisionEntity(reportId, decision, stored(target.type()),
                stored(decision.action())));
        if (report != null) report.resolve(decision.createdAt(), dismiss);
    }

    private Optional<ModerationAccount> lockAccounts(UUID moderatorId, Target target) {
        if (target.type() == TargetType.ALERT) {
            requireAdministrator(accounts.lockForModeration(moderatorId));
            return Optional.empty();
        }
        if (moderatorId.equals(target.id())) {
            var account = accounts.lockForModeration(moderatorId);
            requireAdministrator(account);
            return account;
        }
        // Account mutations always acquire multiple account locks in one order.
        boolean targetFirst = target.id().compareTo(moderatorId) < 0;
        var first = accounts.lockForModeration(targetFirst ? target.id() : moderatorId);
        var second = accounts.lockForModeration(targetFirst ? moderatorId : target.id());
        requireAdministrator(targetFirst ? second : first);
        return targetFirst ? first : second;
    }

    private AbuseReportEntity requireOpenReport(UUID reportId, ModerationRules.Decision decision) {
        var report = reports.findLocked(reportId).orElseThrow(NotFound::new);
        var target = decision.target();
        boolean sameTarget = stored(target.type()).equals(report.targetType) && target.id().equals(report.targetId);
        boolean suspensionOfAuthor = decision.action() == Action.SUSPEND && "alert".equals(report.targetType)
                && findTarget(TargetType.ALERT, report.targetId).map(Target::ownerId).filter(target.id()::equals).isPresent();
        if (!sameTarget && !suspensionOfAuthor) {
            throw new IllegalArgumentException("La decisión no corresponde al objetivo del reporte.");
        }
        if (!"open".equals(report.status)) {
            throw new Conflict("REPORT_ALREADY_RESOLVED", "El reporte ya fue resuelto. Consulta la decisión registrada.",
                    exposedStatus(report.status));
        }
        return report;
    }

    private void applyAlertAction(ModerationRules.Decision decision) {
        var target = decision.target();
        var row = alerts.lockForModeration(target.id()).orElseThrow(Conflict::new);
        if (!row.authorId().equals(target.ownerId())) throw new Conflict();
        boolean hide = decision.action() == Action.HIDE;
        if (hide && row.hiddenAt() != null) throw invalidState("La alerta ya está oculta.", "hidden");
        if (!hide && row.hiddenAt() == null) throw invalidState("La alerta ya está visible.", "visible");
        alerts.setHiddenAt(target.id(), hide ? decision.createdAt() : null);
    }

    private void applyAccountAction(ModerationRules.Decision decision, ModerationAccount account) {
        UUID targetId = decision.target().id();
        boolean suspend = decision.action() == Action.SUSPEND;
        if (suspend && "ADMIN".equals(account.role())) {
            throw new Conflict("PROTECTED_ADMIN", "Las cuentas administradoras no se pueden suspender.",
                    account.state().toLowerCase(Locale.ROOT));
        }
        if (suspend && !account.active()) throw invalidState("La cuenta ya está suspendida.", "suspended");
        if (!suspend && !"SUSPENDED".equals(account.state())) throw invalidState("La cuenta ya está activa.", "active");
        accounts.setSuspended(targetId, suspend);
        if (suspend) events.publishEvent(new AccountSuspended(targetId, decision.createdAt()));
    }

    private static void requireAdministrator(Optional<ModerationAccount> actor) {
        if (actor.filter(ModerationAccount::active).filter(account -> "ADMIN".equals(account.role())).isEmpty()) {
            throw new Forbidden();
        }
    }

    private static Conflict invalidState(String detail, String state) {
        return new Conflict("INVALID_TARGET_STATE", detail, state);
    }

    private static void validateLimit(int limit) {
        if (limit < 1 || limit > 100) throw new IllegalArgumentException("Límite inválido");
    }

    private static String stored(Enum<?> value) { return value.name().toLowerCase(Locale.ROOT); }
    private static String upper(String value) { return value.toUpperCase(Locale.ROOT); }
}
