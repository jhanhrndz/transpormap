package com.jhandev.transpormap.integration;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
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
import com.jhandev.transpormap.moderation.persistence.JdbcModerationRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.postgresql.ds.PGSimpleDataSource;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.context.ConfigurableApplicationContext;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

class JdbcModerationRepositoryIT {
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
        assertTrue(service.openReports(adminJwt, 50).isEmpty());

        service.decide(adminJwt, ModerationRules.TargetType.ALERT, alertId, null,
                ModerationRules.Action.RESTORE, "Restauración administrativa revisada");
        assertTrue(alerts.findVisible(reporter, alertId).isPresent());
        assertEquals(3, count(source, "transpormap_private.tm_moderation_decision"));
        var history = service.decisions(adminJwt, 50);
        assertEquals(3, history.size());
        assertTrue(history.stream().anyMatch(decision -> decision.action() == ModerationRules.Action.RESTORE
                && admin.equals(decision.moderatorId()) && alertId.equals(decision.targetId())));
        assertEquals("actioned", reportStatus(source, created.id()));
    }

    @Test
    void rateLimitsReportsPerAccountAndProtectsTheLastAdministrator() throws Exception {
        migrate();
        UUID reporter = UUID.randomUUID(), admin = UUID.randomUUID();
        account(source, reporter, "USER");
        account(source, admin, "ADMIN");
        UUID separateReporter = UUID.randomUUID();
        account(source, separateReporter, "USER");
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
        assertThrows(ModerationRepository.Conflict.class, () -> service.decide(adminJwt,
                ModerationRules.TargetType.ACCOUNT, admin, reportId, ModerationRules.Action.SUSPEND,
                "No puede dejarse el sistema sin administradores"));
    }

    @Test
    void retentionPurgesResolvedReportsAndAuditAfter180DaysButKeepsOpenAndRecentRecords() throws Exception {
        migrate();
        UUID reporter = UUID.randomUUID(), moderator = UUID.randomUUID(), target = UUID.randomUUID();
        UUID recentReporter = UUID.randomUUID(), openReporter = UUID.randomUUID();
        account(source, reporter, "USER");
        account(source, recentReporter, "USER");
        account(source, openReporter, "USER");
        account(source, moderator, "ADMIN");
        UUID oldResolved = UUID.randomUUID(), recentResolved = UUID.randomUUID(), oldOpen = UUID.randomUUID();
        Instant old = Instant.parse("2026-01-01T00:00:00Z");
        Instant recent = Instant.parse("2026-06-15T00:00:00Z");
        insertReport(source, oldResolved, reporter, target, old, old);
        insertReport(source, recentResolved, recentReporter, target, recent, recent);
        insertOpenReport(source, oldOpen, openReporter, target, old);
        insertDecision(source, UUID.randomUUID(), oldResolved, moderator, target, old);
        insertDecision(source, UUID.randomUUID(), recentResolved, moderator, target, recent);

        var purged = new JdbcModerationRepository(source).purgeResolvedBefore(Instant.parse("2026-05-28T12:00:00Z"));

        assertEquals(1, purged.reportsDeleted());
        assertEquals(1, purged.decisionsDeleted());
        assertEquals(2, count(source, "transpormap_private.tm_abuse_report"));
        assertEquals(1, count(source, "transpormap_private.tm_moderation_decision"));
        assertEquals("open", reportStatus(source, oldOpen));
    }

    private ModerationService service(PGSimpleDataSource source) {
        accountContext = AccountRepositoryTestContext.open(source);
        return new ModerationService(accountContext.getBean(AccountRepository.class), new JdbcModerationRepository(source),
                Clock.fixed(Instant.parse("2026-11-23T12:00:00Z"), ZoneOffset.UTC));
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
