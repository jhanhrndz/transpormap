package com.jhandev.transpormap.integration;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.jhandev.transpormap.alert.AlertCategory;
import com.jhandev.transpormap.alert.CreateAlertCommand;
import com.jhandev.transpormap.alert.GeoPoint;
import com.jhandev.transpormap.alert.PhotoIntent;
import com.jhandev.transpormap.alert.RoadImpact;
import com.jhandev.transpormap.alert.Severity;
import com.jhandev.transpormap.alert.persistence.PostgisInfrastructure;
import com.jhandev.transpormap.alert.persistence.AlertRepository;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import com.jhandev.transpormap.moderation.ModerationRepository;
import com.jhandev.transpormap.moderation.ModerationRules;
import com.jhandev.transpormap.moderation.ModerationService;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.postgresql.ds.PGSimpleDataSource;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.dao.DataIntegrityViolationException;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

class ModerationRepositoryIT {
    private static final DockerImageName IMAGE = DockerImageName.parse(
            "postgis/postgis@sha256:b2379049e1d7623127ec61ba802a44706109bf91c23ec76b8f323888fd037ed9")
            .asCompatibleSubstituteFor("postgres");
    private static final String ISSUER = "https://identity.example.test";
    private static PostgreSQLContainer database;
    private static PGSimpleDataSource source;
    private static String jdbcUrl;
    private static String databaseUser;
    private static String databasePassword;
    private ConfigurableApplicationContext accountContext;

    @AfterEach
    void closeAccountContext() {
        if (accountContext != null) accountContext.close();
    }

    @BeforeAll
    static void startDatabase() {
        String nativeUrl = System.getenv("TRANSPORMAP_TEST_POSTGIS_URL");
        source = new PGSimpleDataSource();
        if (nativeUrl != null && !nativeUrl.isBlank()) {
            if (!nativeUrl.matches("jdbc:postgresql://(?:localhost|127\\.0\\.0\\.1|\\[::1\\]):[0-9]{1,5}/transpormap_test(?:\\?.*)?")) {
                throw new IllegalArgumentException("La BD nativa de pruebas debe ser transpormap_test en loopback.");
            }
            jdbcUrl = nativeUrl;
            databaseUser = requiredEnvironment("TRANSPORMAP_TEST_POSTGIS_USER");
            databasePassword = requiredEnvironment("TRANSPORMAP_TEST_POSTGIS_PASSWORD");
        } else {
            database = new PostgreSQLContainer(IMAGE);
            database.start();
            jdbcUrl = database.getJdbcUrl();
            databaseUser = database.getUsername();
            databasePassword = database.getPassword();
        }
        source.setUrl(jdbcUrl);
        source.setUser(databaseUser);
        source.setPassword(databasePassword);
    }

    @AfterAll
    static void stopDatabase() {
        if (database != null) database.stop();
    }

    @BeforeEach
    void resetDatabase() throws Exception {
        try (var connection = source.getConnection(); var statement = connection.createStatement()) {
            statement.execute("DROP SCHEMA IF EXISTS transpormap_private CASCADE");
            statement.execute("DROP TABLE IF EXISTS public.flyway_schema_history CASCADE");
        }
    }

    @Test
    void reportsAreIdempotentAndModerationEffectsAndAuditAreAtomic() throws Exception {
        migrate();
        var service = service(source);
        var alerts = accountContext.getBean(AlertRepository.class);
        UUID author = UUID.randomUUID(), reporter = UUID.randomUUID(), admin = UUID.randomUUID(), secondAdmin = UUID.randomUUID();
        account(source, author, "USER");
        account(source, reporter, "USER");
        account(source, admin, "ADMIN");
        account(source, secondAdmin, "ADMIN");
        var now = Instant.parse("2026-11-23T12:00:00Z");
        var command = new CreateAlertCommand(UUID.randomUUID(), "Alerta de moderación", "Contenido sintético para pruebas",
                AlertCategory.ACCIDENT, RoadImpact.CLOSED, Severity.HIGH, new GeoPoint(-74.8, 10.99),
                now.minusSeconds(30), PhotoIntent.NONE, null, null, null);
        UUID alertId = alerts.create(author, "moderation-alert-key-123", command, now).id();
        Jwt reporterJwt = jwt(reporter), adminJwt = jwt(admin);

        var created = service.report(reporterJwt, ModerationRules.TargetType.ALERT, alertId, "Alerta contradictoria");
        var replay = service.report(reporterJwt, ModerationRules.TargetType.ALERT, alertId, "Alerta contradictoria");
        assertTrue(created.created());
        assertFalse(replay.created());
        assertEquals(created.id(), replay.id());
        assertEquals(1, service.openReports(adminJwt, 50).size());

        service.decide(adminJwt, ModerationRules.TargetType.ACCOUNT, author, created.id(),
                ModerationRules.Action.SUSPEND, "Autor suspendido por reporte validado");
        assertFalse(accountActive(source, author));
        assertTrue(alerts.findVisible(reporter, alertId).isPresent());
        assertThrows(ModerationService.Forbidden.class, () -> service.report(jwt(author),
                ModerationRules.TargetType.ALERT, alertId, "Reporte de cuenta suspendida"));

        service.decide(adminJwt, ModerationRules.TargetType.ALERT, alertId, null,
                ModerationRules.Action.HIDE, "Revisión confirmó contenido engañoso");
        assertTrue(alerts.findVisible(reporter, alertId).isEmpty());
        var hidden = service.hiddenAlerts(adminJwt, "moderación", null, 10);
        assertEquals(1, hidden.total());
        assertEquals(alertId, hidden.items().getFirst().id());
        UUID hideDecisionId = hidden.items().getFirst().reversalDecisionId();
        assertNotNull(hideDecisionId);
        assertEquals(1, service.indicators(adminJwt).hiddenAlerts());
        assertEquals(1, service.indicators(adminJwt).resolvedReports());
        assertTrue(service.openReports(adminJwt, 50).isEmpty());
        assertEquals(created.id(), service.report(reporterJwt, ModerationRules.TargetType.ALERT, alertId,
                "Reintento después de ocultar").id());
        UUID freshReporter = UUID.randomUUID();
        account(source, freshReporter, "USER");
        assertThrows(ModerationRepository.NotFound.class, () -> service.report(jwt(freshReporter),
                ModerationRules.TargetType.ALERT, alertId, "Contenido no visible"));

        var alreadyHidden = assertThrows(ModerationRepository.Conflict.class,
                () -> service.decide(adminJwt, ModerationRules.TargetType.ALERT, alertId, null,
                        ModerationRules.Action.HIDE, "Ocultamiento duplicado"));
        assertEquals("La alerta ya está oculta.", alreadyHidden.getMessage());
        assertEquals("hidden", alreadyHidden.currentState());
        var alreadyResolved = assertThrows(ModerationRepository.Conflict.class,
                () -> service.decide(jwt(secondAdmin), ModerationRules.TargetType.ALERT, alertId, created.id(),
                        ModerationRules.Action.RESTORE, "Intento de decidir un caso ya resuelto"));
        assertEquals("El reporte ya fue resuelto. Consulta la decisión registrada.", alreadyResolved.getMessage());
        assertEquals("REPORT_ALREADY_RESOLVED", alreadyResolved.code());
        assertEquals("resolved", alreadyResolved.currentState());
        assertEquals(2, count(source, "transpormap_private.tm_moderation_decision"));

        service.decide(adminJwt, ModerationRules.TargetType.ALERT, alertId, null,
                ModerationRules.Action.RESTORE, "Restauración administrativa revisada");
        assertTrue(alerts.findVisible(reporter, alertId).isPresent());
        assertEquals(3, count(source, "transpormap_private.tm_moderation_decision"));
        var history = service.decisions(adminJwt, 50);
        assertEquals(3, history.size());
        assertTrue(history.stream().anyMatch(decision -> decision.action() == ModerationRules.Action.RESTORE
                && admin.equals(decision.moderatorId()) && alertId.equals(decision.targetId())));
        assertEquals("actioned", reportStatus(source, created.id()));
        assertEquals("DECISION_SUPERSEDED", assertThrows(ModerationRepository.Conflict.class,
                () -> service.reverse(adminJwt, hideDecisionId, "Decisión anterior")).code());
        UUID restoredDecisionId = service.history(adminJwt, "administrativa", null, 10).items().getFirst().id();
        service.reverse(adminJwt, restoredDecisionId, "Restauración revisada nuevamente");
        assertTrue(alerts.findVisible(reporter, alertId).isEmpty());
        assertEquals(1, service.hiddenAlerts(adminJwt, null, null, 10).total());
        assertNull(service.hiddenAlerts(adminJwt, null, null, 10).items().getFirst().reversalDecisionId());
    }

    @Test
    void rateLimitsReportsPerAccountAndProtectsEveryAdministrator() throws Exception {
        migrate();
        UUID reporter = UUID.randomUUID(), admin = UUID.randomUUID();
        account(source, reporter, "USER");
        account(source, admin, "ADMIN");
        UUID separateReporter = UUID.randomUUID();
        account(source, separateReporter, "USER");
        UUID otherAdmin = UUID.randomUUID();
        account(source, otherAdmin, "ADMIN");
        var service = service(source);
        Jwt reporterJwt = jwt(reporter), adminJwt = jwt(admin);
        for (int index = 0; index < 5; index++) {
            UUID target = UUID.randomUUID();
            account(source, target, "USER");
            assertTrue(service.report(reporterJwt, ModerationRules.TargetType.ACCOUNT, target,
                    "Cuenta para evaluación").created());
        }
        UUID sixth = UUID.randomUUID();
        account(source, sixth, "USER");
        assertThrows(ModerationRepository.RateLimited.class, () -> service.report(reporterJwt,
                ModerationRules.TargetType.ACCOUNT, sixth, "Sexto reporte en una hora"));

        UUID reportId = service.report(jwt(separateReporter), ModerationRules.TargetType.ACCOUNT, admin,
                "Administrador objetivo").id();
        var self = assertThrows(ModerationRepository.Conflict.class, () -> service.decide(adminJwt,
                ModerationRules.TargetType.ACCOUNT, admin, reportId, ModerationRules.Action.SUSPEND,
                "Autodestino protegido"));
        var other = assertThrows(ModerationRepository.Conflict.class, () -> service.decide(jwt(otherAdmin),
                ModerationRules.TargetType.ACCOUNT, admin, reportId, ModerationRules.Action.SUSPEND,
                "Otro administrador tampoco lo puede suspender"));
        assertEquals("PROTECTED_ADMIN", self.code());
        assertEquals("PROTECTED_ADMIN", other.code());
        assertTrue(accountActive(source, admin));
        assertEquals("open", reportStatus(source, reportId));
        assertEquals(0, count(source, "transpormap_private.tm_moderation_decision"));
    }

    @Test
    void queueSearchAndCursorStayStableWithEqualTimestampsAndDismissal() throws Exception {
        migrate();
        var service = service(source);
        UUID reporter = UUID.randomUUID(), otherReporter = UUID.randomUUID();
        UUID admin = UUID.randomUUID(), target = UUID.randomUUID();
        account(source, reporter, "USER");
        account(source, otherReporter, "USER");
        account(source, admin, "ADMIN");
        account(source, target, "USER");
        UUID firstReport = service.report(jwt(reporter), ModerationRules.TargetType.ACCOUNT, target,
                "Puente 100% inspeccionado").id();
        UUID secondReport = service.report(jwt(otherReporter), ModerationRules.TargetType.ACCOUNT, target,
                "Puente vecino").id();

        var adminJwt = jwt(admin);
        var first = service.queue(adminJwt, "open", "PUENTE", null, 1);
        assertEquals(2, first.total());
        assertNotNull(first.nextCursor());
        var second = service.queue(adminJwt, "open", "puente", first.nextCursor(), 1);
        assertEquals(2, second.total());
        assertNull(second.nextCursor());
        assertEquals(List.of(firstReport, secondReport).stream().sorted((a, b) -> a.toString().compareTo(b.toString())).toList(),
                List.of(first.items().getFirst().id(), second.items().getFirst().id()));
        assertEquals(first.items().getFirst().createdAt(), second.items().getFirst().createdAt());
        assertEquals(1, service.queue(adminJwt, "open", "100%", null, 10).total());
        assertThrows(IllegalArgumentException.class,
                () -> service.queue(adminJwt, "open", "otro", first.nextCursor(), 1));

        var pending = service.reportDetail(adminJwt, firstReport);
        assertEquals("Synthetic", pending.row().owner().alias());
        assertEquals(List.of(ModerationRules.Action.SUSPEND, ModerationRules.Action.DISMISS), pending.allowedActions());
        assertNull(pending.decision());
        assertThrows(IllegalArgumentException.class, () -> service.decide(adminJwt, ModerationRules.TargetType.ACCOUNT,
                target, null, ModerationRules.Action.DISMISS, "Falta el reporte"));
        service.decide(adminJwt, ModerationRules.TargetType.ACCOUNT, target, firstReport,
                ModerationRules.Action.DISMISS, "No hay evidencia de infracción");
        assertTrue(accountActive(source, target));
        assertEquals(1, service.queue(adminJwt, "open", null, null, 10).total());
        assertEquals("dismissed", service.queue(adminJwt, "resolved", null, null, 10).items().getFirst().status());
        var dismissed = service.reportDetail(adminJwt, firstReport);
        assertEquals("dismissed", dismissed.row().report().status());
        assertEquals(ModerationRules.Action.DISMISS, dismissed.decision().action());
        assertEquals("Synthetic", dismissed.decision().moderatorAlias());
        assertEquals(List.of(), dismissed.allowedActions());
    }

    @Test
    void reversesOnlyTheLatestEligibleDecisionAndKeepsTheOriginalAudit() throws Exception {
        migrate();
        var service = service(source);
        UUID moderator = UUID.randomUUID(), driver = UUID.randomUUID();
        account(source, moderator, "ADMIN");
        account(source, driver, "USER");
        Jwt jwt = jwt(moderator);
        service.decide(jwt, ModerationRules.TargetType.ACCOUNT, driver, null,
                ModerationRules.Action.SUSPEND, "Primera suspensión");
        var original = service.history(jwt, null, null, 50).items().getFirst();
        assertTrue(original.reversible());
        assertFalse(original.reverted());
        assertEquals(driver, service.suspendedAccounts(jwt, null, null, 10).items().getFirst().id());
        assertEquals(original.id(), service.suspendedAccounts(jwt, null, null, 10).items().getFirst().reversalDecisionId());
        assertEquals(1, service.indicators(jwt).suspendedAccounts());
        assertTrue(service.hiddenAlerts(jwt, null, null, 10).items().isEmpty());

        service.reverse(jwt, original.id(), "Verificación completada");
        assertTrue(accountActive(source, driver));
        assertTrue(service.suspendedAccounts(jwt, null, null, 10).items().isEmpty());
        var history = service.history(jwt, null, null, 1);
        var next = service.history(jwt, null, history.nextCursor(), 1);
        var entries = java.util.stream.Stream.concat(history.items().stream(), next.items().stream()).toList();
        assertEquals(2, entries.size());
        assertTrue(entries.stream().anyMatch(row -> row.id().equals(original.id()) && row.reverted()));
        assertTrue(entries.stream().anyMatch(row -> row.reverses() != null
                && row.reverses().id().equals(original.id()) && !row.reversible()));
        assertEquals("DECISION_ALREADY_REVERSED", assertThrows(ModerationRepository.Conflict.class,
                () -> service.reverse(jwt, original.id(), "Repetición")).code());
        assertEquals(0, service.indicators(jwt).suspendedAccounts());
    }

    @Test
    void suspendedRegistryPaginatesPastAuditedAccountsToLegacyRows() throws Exception {
        migrate();
        var service = service(source);
        UUID moderator = UUID.randomUUID(), recent = UUID.randomUUID(), legacy = UUID.randomUUID();
        account(source, moderator, "ADMIN");
        account(source, recent, "USER");
        account(source, legacy, "USER");
        try (var connection = source.getConnection(); var statement = connection.prepareStatement(
                "update transpormap_private.tm_account set state = 'SUSPENDED' where id = ?")) {
            statement.setObject(1, legacy);
            assertEquals(1, statement.executeUpdate());
        }
        Jwt jwt = jwt(moderator);
        service.decide(jwt, ModerationRules.TargetType.ACCOUNT, recent, null, ModerationRules.Action.SUSPEND, "Incidente");
        var first = service.suspendedAccounts(jwt, null, null, 1);
        assertEquals(2, first.total());
        assertEquals(recent, first.items().getFirst().id());
        var second = service.suspendedAccounts(jwt, null, first.nextCursor(), 1);
        assertEquals(legacy, second.items().getFirst().id());
        assertNull(second.items().getFirst().suspendedAt());
        assertNull(second.items().getFirst().reversalDecisionId());
        assertNull(second.nextCursor());
    }

    @Test
    void concurrentReversalsKeepOnlyOneInverseDecision() throws Exception {
        migrate();
        var service = service(source);
        UUID firstAdmin = UUID.randomUUID(), secondAdmin = UUID.randomUUID(), target = UUID.randomUUID();
        account(source, firstAdmin, "ADMIN");
        account(source, secondAdmin, "ADMIN");
        account(source, target, "USER");
        Jwt jwt = jwt(firstAdmin);
        service.decide(jwt, ModerationRules.TargetType.ACCOUNT, target, null, ModerationRules.Action.SUSPEND, "Incidente");
        UUID decision = service.history(jwt, null, null, 10).items().getFirst().id();
        var start = new CyclicBarrier(2);
        try (var workers = Executors.newFixedThreadPool(2)) {
            var first = workers.submit(() -> reverseConcurrently(service, firstAdmin, decision, start));
            var second = workers.submit(() -> reverseConcurrently(service, secondAdmin, decision, start));
            assertEquals(Set.of("accepted", "DECISION_ALREADY_REVERSED"),
                    Set.of(first.get(15, TimeUnit.SECONDS), second.get(15, TimeUnit.SECONDS)));
        }
        assertTrue(accountActive(source, target));
        assertEquals(2, count(source, "transpormap_private.tm_moderation_decision"));
    }

    private String reverseConcurrently(ModerationService service, UUID moderator, UUID decision, CyclicBarrier start)
            throws Exception {
        start.await(10, TimeUnit.SECONDS);
        try {
            service.reverse(jwt(moderator), decision, "Incidente aclarado");
            return "accepted";
        } catch (ModerationRepository.Conflict conflict) {
            return conflict.code();
        }
    }

    @Test
    void concurrentDecisionsOnOneReportPersistOnlyOneEffectAndAuditRow() throws Exception {
        migrate();
        var service = service(source);
        UUID reporter = UUID.randomUUID(), firstAdmin = UUID.randomUUID(), secondAdmin = UUID.randomUUID();
        UUID target = UUID.randomUUID();
        account(source, reporter, "USER");
        account(source, firstAdmin, "ADMIN");
        account(source, secondAdmin, "ADMIN");
        account(source, target, "USER");
        UUID reportId = service.report(jwt(reporter), ModerationRules.TargetType.ACCOUNT, target,
                "Revisión en paralelo").id();

        var start = new CyclicBarrier(2);
        try (var workers = Executors.newFixedThreadPool(2)) {
            var first = workers.submit(() -> suspendConcurrently(service, firstAdmin, target, reportId, start));
            var second = workers.submit(() -> suspendConcurrently(service, secondAdmin, target, reportId, start));
            var outcomes = List.of(first.get(15, TimeUnit.SECONDS), second.get(15, TimeUnit.SECONDS));
            assertEquals(1, outcomes.stream().filter("accepted"::equals).count());
            assertEquals(1, outcomes.stream().filter("REPORT_ALREADY_RESOLVED"::equals).count());
        }
        assertFalse(accountActive(source, target));
        assertEquals("actioned", reportStatus(source, reportId));
        assertEquals(1, count(source, "transpormap_private.tm_moderation_decision"));
    }

    @Test
    void failedAuditInsertRollsBackTheAccountAndReportTogether() throws Exception {
        migrate();
        var service = service(source);
        UUID reporter = UUID.randomUUID(), admin = UUID.randomUUID(), target = UUID.randomUUID();
        account(source, reporter, "USER");
        account(source, admin, "ADMIN");
        account(source, target, "USER");
        UUID reportId = service.report(jwt(reporter), ModerationRules.TargetType.ACCOUNT, target,
                "Reporte de prueba del rollback").id();
        try (var connection = source.getConnection(); var statement = connection.createStatement()) {
            statement.execute("""
                    ALTER TABLE transpormap_private.tm_moderation_decision
                    ADD CONSTRAINT test_force_audit_failure CHECK (reason <> 'Forzar rollback')
                    """);
        }

        assertThrows(DataIntegrityViolationException.class, () -> service.decide(jwt(admin),
                ModerationRules.TargetType.ACCOUNT, target, reportId, ModerationRules.Action.SUSPEND, "Forzar rollback"));
        assertTrue(accountActive(source, target));
        assertEquals("open", reportStatus(source, reportId));
        assertEquals(0, count(source, "transpormap_private.tm_moderation_decision"));
    }

    @Test
    void moderationKeepsOlderReportsAndAuditEntriesWhenResolvingTheQueue() throws Exception {
        migrate();
        UUID reporter = UUID.randomUUID(), moderator = UUID.randomUUID(), target = UUID.randomUUID();
        UUID recentReporter = UUID.randomUUID(), openReporter = UUID.randomUUID();
        account(source, reporter, "USER");
        account(source, recentReporter, "USER");
        account(source, openReporter, "USER");
        account(source, moderator, "ADMIN");
        account(source, target, "USER");
        UUID oldResolved = UUID.randomUUID(), recentResolved = UUID.randomUUID(), oldOpen = UUID.randomUUID();
        Instant old = Instant.parse("2026-01-01T00:00:00Z");
        Instant recent = Instant.parse("2026-06-15T00:00:00Z");
        insertReport(source, oldResolved, reporter, target, old, old);
        insertReport(source, recentResolved, recentReporter, target, recent, recent);
        insertOpenReport(source, oldOpen, openReporter, target, old);
        insertDecision(source, UUID.randomUUID(), oldResolved, moderator, target, old);
        insertDecision(source, UUID.randomUUID(), recentResolved, moderator, target, recent);

        var service = service(source);
        assertEquals(oldOpen, service.openReports(jwt(moderator), 50).getFirst().id());
        service.decide(jwt(moderator), ModerationRules.TargetType.ACCOUNT, target, oldOpen,
                ModerationRules.Action.SUSPEND, "Resolución posterior");

        assertEquals(3, count(source, "transpormap_private.tm_abuse_report"));
        assertEquals(3, count(source, "transpormap_private.tm_moderation_decision"));
        assertEquals("actioned", reportStatus(source, oldOpen));
        assertEquals("actioned", reportStatus(source, oldResolved));
        assertTrue(service.decisions(jwt(moderator), 50).stream()
                .anyMatch(decision -> oldResolved.equals(decision.reportId()) && old.equals(decision.createdAt())));
    }

    private ModerationService service(PGSimpleDataSource source) {
        accountContext = AccountRepositoryTestContext.open(source);
        return new ModerationService(accountContext.getBean(AccountRepository.class), accountContext.getBean(ModerationRepository.class),
                Clock.fixed(Instant.parse("2026-11-23T12:00:00Z"), ZoneOffset.UTC));
    }

    private static String suspendConcurrently(ModerationService service, UUID admin, UUID target,
            UUID reportId, CyclicBarrier start) throws Exception {
        start.await(10, TimeUnit.SECONDS);
        try {
            service.decide(jwt(admin), ModerationRules.TargetType.ACCOUNT, target, reportId,
                    ModerationRules.Action.SUSPEND, "Decisión simultánea");
            return "accepted";
        } catch (ModerationRepository.Conflict conflict) {
            return conflict.code();
        }
    }

    private static String requiredEnvironment(String name) {
        String value = System.getenv(name);
        if (value == null || value.isBlank()) throw new IllegalArgumentException(name + " es obligatorio para PostGIS nativo.");
        return value;
    }

    private static void migrate() throws Exception {
        PostgisInfrastructure.connectAndMigrate(jdbcUrl, databaseUser, databasePassword);
    }

    private static void account(PGSimpleDataSource source, UUID id, String role) throws Exception {
        try (var connection = source.getConnection(); var statement = connection.prepareStatement("""
                INSERT INTO transpormap_private.tm_account
                    (id,issuer,subject,alias,state,role) VALUES (?, ?, ?, 'Synthetic', 'ACTIVE', ?)
                """)) {
            statement.setObject(1, id);
            statement.setString(2, ISSUER);
            statement.setString(3, id.toString());
            statement.setString(4, role);
            statement.executeUpdate();
        }
    }

    private static Jwt jwt(UUID subject) {
        return Jwt.withTokenValue("synthetic").header("alg", "none").claim("iss", ISSUER)
                .subject(subject.toString()).build();
    }

    private static long count(PGSimpleDataSource source, String table) throws Exception {
        try (var connection = source.getConnection(); var statement = connection.createStatement();
             var result = statement.executeQuery("SELECT count(*) FROM " + table)) {
            result.next();
            return result.getLong(1);
        }
    }

    private static String reportStatus(PGSimpleDataSource source, UUID reportId) throws Exception {
        try (var connection = source.getConnection(); var statement = connection.prepareStatement(
                "SELECT status FROM transpormap_private.tm_abuse_report WHERE id=?")) {
            statement.setObject(1, reportId);
            try (var result = statement.executeQuery()) {
                result.next();
                return result.getString(1);
            }
        }
    }

    private static boolean accountActive(PGSimpleDataSource source, UUID accountId) throws Exception {
        try (var connection = source.getConnection(); var statement = connection.prepareStatement(
                "SELECT state='ACTIVE' FROM transpormap_private.tm_account WHERE id=?")) {
            statement.setObject(1, accountId);
            try (var result = statement.executeQuery()) {
                result.next();
                return result.getBoolean(1);
            }
        }
    }

    private static void insertReport(PGSimpleDataSource source, UUID id, UUID reporter, UUID target,
            Instant created, Instant resolved) throws Exception {
        try (var connection = source.getConnection(); var statement = connection.prepareStatement("""
                INSERT INTO transpormap_private.tm_abuse_report
                    (id,reporter_id,target_type,target_id,reason,status,created_at,resolved_at)
                VALUES (?,?,'account',?,'Reporte sintético','actioned',?,?)
                """)) {
            statement.setObject(1, id); statement.setObject(2, reporter); statement.setObject(3, target);
            statement.setObject(4, created.atOffset(ZoneOffset.UTC)); statement.setObject(5, resolved.atOffset(ZoneOffset.UTC));
            statement.executeUpdate();
        }
    }

    private static void insertOpenReport(PGSimpleDataSource source, UUID id, UUID reporter, UUID target,
            Instant created) throws Exception {
        try (var connection = source.getConnection(); var statement = connection.prepareStatement("""
                INSERT INTO transpormap_private.tm_abuse_report
                    (id,reporter_id,target_type,target_id,reason,status,created_at)
                VALUES (?,?,'account',?,'Reporte sintético','open',?)
                """)) {
            statement.setObject(1, id); statement.setObject(2, reporter); statement.setObject(3, target);
            statement.setObject(4, created.atOffset(ZoneOffset.UTC)); statement.executeUpdate();
        }
    }

    private static void insertDecision(PGSimpleDataSource source, UUID id, UUID report, UUID moderator,
            UUID target, Instant created) throws Exception {
        try (var connection = source.getConnection(); var statement = connection.prepareStatement("""
                INSERT INTO transpormap_private.tm_moderation_decision
                    (id,report_id,moderator_id,target_type,target_id,action,reason,created_at)
                VALUES (?,?,?,'account',?,'suspend','Acción sintética',?)
                """)) {
            statement.setObject(1, id); statement.setObject(2, report); statement.setObject(3, moderator);
            statement.setObject(4, target); statement.setObject(5, created.atOffset(ZoneOffset.UTC));
            statement.executeUpdate();
        }
    }
}
