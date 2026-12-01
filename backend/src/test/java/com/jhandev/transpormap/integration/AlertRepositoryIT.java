package com.jhandev.transpormap.integration;

import static org.junit.jupiter.api.Assertions.*;

import com.jhandev.transpormap.alert.*;
import com.jhandev.transpormap.alert.persistence.AlertRepository;
import com.jhandev.transpormap.alert.persistence.PostgisInfrastructure;
import com.jhandev.transpormap.alert.api.AlertApplicationService;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import java.time.Clock;
import java.time.ZoneOffset;
import java.util.HashSet;
import java.util.Set;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.AfterEach;
import org.springframework.context.ConfigurableApplicationContext;
import org.postgresql.ds.PGSimpleDataSource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import org.springframework.security.oauth2.jwt.Jwt;

@Testcontainers
class AlertRepositoryIT {
    private static final DockerImageName IMAGE = DockerImageName.parse(
            "postgis/postgis@sha256:b2379049e1d7623127ec61ba802a44706109bf91c23ec76b8f323888fd037ed9")
            .asCompatibleSubstituteFor("postgres");
    @Container private final PostgreSQLContainer DATABASE = new PostgreSQLContainer(IMAGE);
    private ConfigurableApplicationContext persistence;

    private AlertRepository migratedRepository(PGSimpleDataSource source, int quota) {
        PostgisInfrastructure.connectAndMigrate(DATABASE.getJdbcUrl(), DATABASE.getUsername(), DATABASE.getPassword());
        persistence = AccountRepositoryTestContext.open(source, quota);
        return persistence.getBean(AlertRepository.class);
    }

    @AfterEach
    void closePersistence() {
        if (persistence != null) persistence.close();
    }

    @Test
    void attachesOptionalPhotoWithoutDeclaringAQueuedPhoto() throws Exception {
        var source = new PGSimpleDataSource();
        source.setUrl(DATABASE.getJdbcUrl()); source.setUser(DATABASE.getUsername()); source.setPassword(DATABASE.getPassword());
        var repo = migratedRepository(source, 5);
        UUID author = UUID.randomUUID();
        try (var connection = source.getConnection(); var statement = connection.prepareStatement(
                "INSERT INTO transpormap_private.tm_account VALUES (?, 'https://identity.example.test', ?, 'Demo', 'ACTIVE','USER')")) {
            statement.setObject(1, author); statement.setString(2, "photo-optional-" + author); statement.executeUpdate();
        }
        Instant received = Instant.now();
        var command = new CreateAlertCommand(UUID.randomUUID(), "Alerta con foto", "Evidencia de cierre vial",
                AlertCategory.ACCIDENT, RoadImpact.CLOSED, Severity.HIGH, new GeoPoint(10.99, -74.8),
                received.minusSeconds(30), PhotoIntent.NONE, null, null, null);
        UUID alertId = repo.create(author, "photo-optional-key-123", command, received).id();
        String key = UUID.randomUUID() + ".jpg";
        assertTrue(repo.attachPhoto(author, alertId, key, 10, "c".repeat(64)));
        assertFalse(repo.attachPhoto(author, alertId, key, 10, "c".repeat(64)));
        assertEquals(alertId, repo.create(author, "photo-optional-key-123", command, received).id());
    }

    @Test
    void refusesNewPhotoForAnAlertClosedBeforeUpload() throws Exception {
        var source = new PGSimpleDataSource();
        source.setUrl(DATABASE.getJdbcUrl()); source.setUser(DATABASE.getUsername()); source.setPassword(DATABASE.getPassword());
        var repo = migratedRepository(source, 5);
        UUID author = UUID.randomUUID();
        try (var connection = source.getConnection(); var statement = connection.prepareStatement(
                "INSERT INTO transpormap_private.tm_account VALUES (?, 'https://identity.example.test', ?, 'Demo', 'ACTIVE','USER')")) {
            statement.setObject(1, author); statement.setString(2, "photo-closed-" + author); statement.executeUpdate();
        }
        Instant received = Instant.now();
        var command = new CreateAlertCommand(UUID.randomUUID(), "Alerta con foto", "Evidencia de cierre vial",
                AlertCategory.ACCIDENT, RoadImpact.CLOSED, Severity.HIGH, new GeoPoint(10.99, -74.8),
                received.minusSeconds(30), PhotoIntent.PENDING, null, null, null);
        UUID alertId = repo.create(author, "photo-closed-key-12345", command, received).id();
        try (var connection = source.getConnection(); var statement = connection.prepareStatement(
                "UPDATE transpormap_private.tm_alert SET closed_at=now() WHERE id=?")) {
            statement.setObject(1, alertId); statement.executeUpdate();
        }

        assertThrows(AlertRepository.Unavailable.class,
                () -> repo.attachPhoto(author, alertId, UUID.randomUUID() + ".jpg", 10, "a".repeat(64)));
    }

    @Test
    void acceptsPhotoForAnExpiredButNotRemovedOrClosedAlert() throws Exception {
        var source = new PGSimpleDataSource();
        source.setUrl(DATABASE.getJdbcUrl()); source.setUser(DATABASE.getUsername()); source.setPassword(DATABASE.getPassword());
        var repo = migratedRepository(source, 5);
        UUID author = UUID.randomUUID();
        try (var connection = source.getConnection(); var statement = connection.prepareStatement(
                "INSERT INTO transpormap_private.tm_account VALUES (?, 'https://identity.example.test', ?, 'Demo', 'ACTIVE','USER')")) {
            statement.setObject(1, author); statement.setString(2, "photo-expired-" + author); statement.executeUpdate();
        }
        Instant received = Instant.now();
        var command = new CreateAlertCommand(UUID.randomUUID(), "Alerta histórica con foto", "Envío recuperado tras desconexión",
                AlertCategory.ACCIDENT, RoadImpact.CLOSED, Severity.HIGH, new GeoPoint(10.99, -74.8),
                received.minusSeconds(25 * 3600), PhotoIntent.PENDING, null, null, null);
        UUID alertId = repo.create(author, "photo-expired-key-12345", command, received).id();
        String key = UUID.randomUUID() + ".jpg";
        String sha256 = "b".repeat(64);

        assertTrue(repo.attachPhoto(author, alertId, key, 10, sha256));
        assertFalse(repo.attachPhoto(author, alertId, key, 10, sha256));
    }

    @Test
    void createsOnceAndRejectsConflictingReplay() throws Exception {
        var source = new PGSimpleDataSource();
        source.setUrl(DATABASE.getJdbcUrl());
        source.setUser(DATABASE.getUsername());
        source.setPassword(DATABASE.getPassword());
        UUID author = UUID.randomUUID();
        var repo = migratedRepository(source, 5);
        try (var connection = source.getConnection();
             var statement = connection.prepareStatement("INSERT INTO transpormap_private.tm_account VALUES (?, 'https://identity.example.test','subject','Demo','ACTIVE','USER')")) {
            statement.setObject(1, author);
            statement.executeUpdate();
        }
        var observed = Instant.parse("2026-01-01T10:00:00Z");
        var command = new CreateAlertCommand(UUID.randomUUID(), "Alerta demo", "Descripción sintética",
                AlertCategory.ACCIDENT, RoadImpact.CLOSED, Severity.UNKNOWN, new GeoPoint(10.99, -74.8),
                observed, PhotoIntent.NONE, null, null, null);
        var first = repo.create(author, "synthetic-key-123456", command, observed);
        var retry = repo.create(author, "synthetic-key-123456", command, observed.plusSeconds(5));
        assertTrue(first.created());
        assertFalse(retry.created());
        assertEquals(first.id(), retry.id());
        assertEquals(-74.8, repo.findVisible(author, first.id()).orElseThrow().location().longitude(), 0.0000001);
        var changed = new CreateAlertCommand(command.clientReportId(), "Título cambiado", command.description(),
                command.category(), command.impact(), command.severity(), command.location(), command.observedAt(),
                command.photoIntent(), null, null, null);
        assertThrows(AlertRepository.Conflict.class,
                () -> repo.create(author, "synthetic-key-123456", changed, observed));
        assertThrows(AlertRepository.Conflict.class,
                () -> repo.create(author, "different-key-123456", command, observed));
        assertEquals(1, repo.listVisible(author, 100).size());
        try (var connection = source.getConnection();
             var statement = connection.prepareStatement("UPDATE transpormap_private.tm_alert SET removed_at = now() WHERE id = ?")) {
            statement.setObject(1, first.id());
            statement.executeUpdate();
        }
        assertTrue(repo.findVisible(author, first.id()).isEmpty());
        assertTrue(repo.listVisible(author, 100).isEmpty());
        assertThrows(AlertRepository.Unavailable.class,
                () -> repo.create(author, "synthetic-key-123456", command, observed));
        try (var connection = source.getConnection();
             var statement = connection.prepareStatement("UPDATE transpormap_private.tm_account SET state = 'SUSPENDED' WHERE id = ?")) {
            statement.setObject(1, author);
            statement.executeUpdate();
        }
        assertThrows(AlertRepository.Unavailable.class, () -> repo.listVisible(author, 100));
    }

    @Test
    void ownHistoryKeepsAStableAccountBoundCursorAndExcludesHiddenReportsForDrivers() throws Exception {
        var source = new PGSimpleDataSource();
        source.setUrl(DATABASE.getJdbcUrl()); source.setUser(DATABASE.getUsername()); source.setPassword(DATABASE.getPassword());
        var repo = migratedRepository(source, 10);
        UUID author = UUID.randomUUID(), other = UUID.randomUUID(), administrator = UUID.randomUUID();
        try (var connection = source.getConnection(); var statement = connection.prepareStatement("""
                INSERT INTO transpormap_private.tm_account (id, issuer, subject, alias, state, role)
                VALUES (?, 'https://identity.example.test', ?, 'Demo', 'ACTIVE', ?)
                """)) {
            for (UUID account : Set.of(author, other, administrator)) {
                statement.setObject(1, account);
                statement.setString(2, account.toString());
                statement.setString(3, account.equals(administrator) ? "ADMIN" : "USER");
                statement.executeUpdate();
            }
        }
        Instant now = Instant.parse("2026-06-01T12:00:00Z");
        UUID expired = publishHistoryAlert(repo, author, now.minusSeconds(100_000), now);
        UUID active = publishHistoryAlert(repo, author, now, now);
        UUID closed = publishHistoryAlert(repo, author, now, now);
        UUID hidden = publishHistoryAlert(repo, author, now, now);
        UUID otherAlert = publishHistoryAlert(repo, other, now, now);
        UUID hiddenAdmin = publishHistoryAlert(repo, administrator, now, now);
        try (var connection = source.getConnection(); var statement = connection.prepareStatement("""
                UPDATE transpormap_private.tm_alert
                SET closed_at = CASE WHEN id = ? THEN received_at END,
                    removed_at = CASE WHEN id <> ? THEN received_at END
                WHERE id IN (?, ?, ?)
                """)) {
            statement.setObject(1, closed);
            statement.setObject(2, closed);
            statement.setObject(3, closed);
            statement.setObject(4, hidden);
            statement.setObject(5, hiddenAdmin);
            assertEquals(3, statement.executeUpdate());
        }
        var service = new AlertApplicationService(persistence.getBean(AccountRepository.class), repo,
                Clock.fixed(now.plusSeconds(10), ZoneOffset.UTC));
        var ownerJwt = historyJwt(author);
        var first = service.listOwn(ownerJwt, 2, null);
        assertEquals(3, first.total());
        assertEquals(2, first.items().size());
        assertNotNull(first.nextCursor());
        assertThrows(IllegalArgumentException.class, () -> service.listOwn(historyJwt(other), 2, first.nextCursor()));
        assertThrows(IllegalArgumentException.class, () -> service.list(ownerJwt, 2, first.nextCursor()));
        assertEquals(otherAlert, service.listOwn(historyJwt(other), 2, null).items().getFirst().id());

        UUID newer = publishHistoryAlert(repo, author, now, now.plusSeconds(1));
        var second = service.listOwn(ownerJwt, 2, first.nextCursor());
        assertEquals(4, second.total());
        assertNull(second.nextCursor());
        var items = java.util.stream.Stream.concat(first.items().stream(), second.items().stream()).toList();
        assertEquals(Set.of(expired, active, closed), Set.copyOf(items.stream().map(AlertApplicationService.View::id).toList()));
        assertEquals(Set.of("expired", "active", "closed"),
                Set.copyOf(items.stream().map(AlertApplicationService.View::status).toList()));
        assertTrue(items.stream().allMatch(AlertApplicationService.View::isAuthor));
        assertEquals(newer, service.listOwn(ownerJwt, 2, null).items().getFirst().id());

        var adminPage = service.listOwn(historyJwt(administrator), 2, null);
        assertEquals(1, adminPage.total());
        assertEquals(hiddenAdmin, adminPage.items().getFirst().id());
        assertTrue(adminPage.items().getFirst().hidden());
    }

    private static UUID publishHistoryAlert(AlertRepository repo, UUID author, Instant observed, Instant received)
            throws Exception {
        var command = new CreateAlertCommand(UUID.randomUUID(), "Alerta propia", "Prueba del historial personal",
                AlertCategory.ACCIDENT, RoadImpact.CLOSED, Severity.HIGH, new GeoPoint(10.99, -74.8),
                observed, PhotoIntent.NONE, null, null, null);
        return repo.create(author, "own-history-" + UUID.randomUUID(), command, received).id();
    }

    private static Jwt historyJwt(UUID account) {
        return Jwt.withTokenValue("test-token").header("alg", "RS256").subject(account.toString())
                .issuer("https://identity.example.test").build();
    }

    @Test
    void serializesConcurrentFirstPublicationAndReplayForAnAuthor() throws Exception {
        var source = new PGSimpleDataSource();
        source.setUrl(DATABASE.getJdbcUrl());
        source.setUser(DATABASE.getUsername());
        source.setPassword(DATABASE.getPassword());
        var repo = migratedRepository(source, 5);
        UUID author = UUID.randomUUID();
        try (var connection = source.getConnection();
             var statement = connection.prepareStatement("""
                     INSERT INTO transpormap_private.tm_account
                     VALUES (?, 'https://identity.example.test', 'concurrent', 'Demo', 'ACTIVE', 'USER')
                     """)) {
            statement.setObject(1, author);
            statement.executeUpdate();
        }
        Instant received = Instant.parse("2026-01-01T10:00:00Z");
        var command = new CreateAlertCommand(UUID.randomUUID(), "Publicación concurrente", "Tramo bajo observación",
                AlertCategory.ACCIDENT, RoadImpact.CLOSED, Severity.HIGH, new GeoPoint(10.99, -74.8),
                received, PhotoIntent.NONE, null, null, null);
        var ready = new CountDownLatch(2);
        try (var pool = Executors.newFixedThreadPool(2)) {
            java.util.concurrent.Callable<AlertRepository.Created> attempt = () -> {
                ready.countDown();
                if (!ready.await(5, TimeUnit.SECONDS)) throw new IllegalStateException("Intentos sin sincronizar");
                return repo.create(author, "concurrent-replay-key-123", command, received);
            };
            var first = pool.submit(attempt);
            var second = pool.submit(attempt);
            var firstResult = first.get(10, TimeUnit.SECONDS);
            var secondResult = second.get(10, TimeUnit.SECONDS);
            assertEquals(firstResult.id(), secondResult.id());
            assertNotEquals(firstResult.created(), secondResult.created());
            assertEquals(1, repo.listVisible(author, 10).size());
        }
    }

    @Test
    void limitsNewAlertPublicationsPerAccountWithoutBlockingIdempotentReplay() throws Exception {
        var source = new PGSimpleDataSource();
        source.setUrl(DATABASE.getJdbcUrl()); source.setUser(DATABASE.getUsername()); source.setPassword(DATABASE.getPassword());
        var repo = migratedRepository(source, 2);
        UUID author = UUID.randomUUID();
        try (var connection = source.getConnection(); var statement = connection.prepareStatement(
                "INSERT INTO transpormap_private.tm_account VALUES (?, 'https://identity.example.test', ?, 'Demo', 'ACTIVE','USER')")) {
            statement.setObject(1, author); statement.setString(2, "limit-" + author); statement.executeUpdate();
        }
        Instant received = Instant.parse("2026-01-01T10:00:00Z");
        var firstCommand = new CreateAlertCommand(UUID.randomUUID(), "Primer reporte", "Descripción de prueba válida",
                AlertCategory.ACCIDENT, RoadImpact.CLOSED, Severity.HIGH, new GeoPoint(10.99, -74.8),
                received, PhotoIntent.NONE, null, null, null);
        String firstKey = "publication-limit-key-0001";
        assertTrue(repo.create(author, firstKey, firstCommand, received).created());
        assertFalse(repo.create(author, firstKey, firstCommand, received.plusSeconds(1)).created());
        var secondCommand = new CreateAlertCommand(UUID.randomUUID(), "Segundo reporte", "Descripción de prueba válida",
                AlertCategory.ACCIDENT, RoadImpact.CLOSED, Severity.HIGH, new GeoPoint(10.99, -74.8),
                received, PhotoIntent.NONE, null, null, null);
        assertTrue(repo.create(author, "publication-limit-key-0002", secondCommand, received).created());
        var thirdCommand = new CreateAlertCommand(UUID.randomUUID(), "Tercer reporte", "Descripción de prueba válida",
                AlertCategory.ACCIDENT, RoadImpact.CLOSED, Severity.HIGH, new GeoPoint(10.99, -74.8),
                received, PhotoIntent.NONE, null, null, null);
        var limited = assertThrows(AlertRepository.RateLimited.class,
                () -> repo.create(author, "publication-limit-key-0003", thirdCommand, received));
        assertTrue(limited.retryAfterSeconds() > 0);
    }

    @Test
    void paginatesMoreThanTwentyAlertsWithoutLosingEqualTimestampRows() throws Exception {
        var source = new PGSimpleDataSource();
        source.setUrl(DATABASE.getJdbcUrl()); source.setUser(DATABASE.getUsername()); source.setPassword(DATABASE.getPassword());
        var repo = migratedRepository(source, 25);
        UUID author=UUID.randomUUID();
        String subject="subject-"+author;
        try (var connection=source.getConnection(); var p=connection.prepareStatement(
                "INSERT INTO transpormap_private.tm_account VALUES (?, 'https://identity.example.test', ?, 'Demo', 'ACTIVE', 'USER')")) {
            p.setObject(1,author); p.setString(2,subject); p.executeUpdate();
        }
        Instant observed=Instant.parse("2026-01-01T10:00:00Z");
        for (int i=0;i<21;i++) {
            var command=new CreateAlertCommand(UUID.randomUUID(),"Alerta demo", "Descripción sintética",AlertCategory.ACCIDENT,
                    RoadImpact.CLOSED,Severity.UNKNOWN,new GeoPoint(10.99,-74.8),observed,PhotoIntent.NONE,null,null,null);
            repo.create(author,UUID.randomUUID().toString(),command,observed);
        }
        var jwt=Jwt.withTokenValue("synthetic").header("alg","none")
                .claim("iss","https://identity.example.test").subject(subject).build();
        {
            var service = new AlertApplicationService(persistence.getBean(AccountRepository.class), repo,
                    Clock.fixed(observed, ZoneOffset.UTC));
            var first=service.list(jwt,20,null);
            assertEquals(20,first.items().size());
            assertNotNull(first.nextCursor());
            var second=service.list(jwt,20,first.nextCursor());
            assertEquals(1,second.items().size());
            assertNull(second.nextCursor());
            var identities=new HashSet<UUID>();
            first.items().forEach(alert -> identities.add(alert.id()));
            second.items().forEach(alert -> identities.add(alert.id()));
            assertEquals(21,identities.size());
        }
    }
}
