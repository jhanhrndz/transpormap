package com.jhandev.transpormap.alert.api;

import static org.junit.jupiter.api.Assertions.*;

import com.jhandev.transpormap.alert.AlertCategory;
import com.jhandev.transpormap.alert.CreateAlertCommand;
import com.jhandev.transpormap.alert.GeoPoint;
import com.jhandev.transpormap.alert.PhotoIntent;
import com.jhandev.transpormap.alert.RoadImpact;
import com.jhandev.transpormap.alert.Severity;
import com.jhandev.transpormap.alert.persistence.AlertRepository;
import com.jhandev.transpormap.alert.persistence.PostgisInfrastructure;
import com.jhandev.transpormap.integration.AccountRepositoryTestContext;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.postgresql.ds.PGSimpleDataSource;
import org.springframework.core.io.ClassPathResource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@Testcontainers
class DemoResetPostgisIT {
    private static final DockerImageName IMAGE = DockerImageName.parse(
            "postgis/postgis@sha256:b2379049e1d7623127ec61ba802a44706109bf91c23ec76b8f323888fd037ed9")
            .asCompatibleSubstituteFor("postgres");
    @Container private final PostgreSQLContainer db = new PostgreSQLContainer(IMAGE).withDatabaseName("transpormap_demo_test");
    private PGSimpleDataSource source;

    @BeforeEach void prepare() throws Exception {
        PostgisInfrastructure.connectAndMigrate(db.getJdbcUrl(), db.getUsername(), db.getPassword());
        source = new PGSimpleDataSource();
        source.setUrl(db.getJdbcUrl()); source.setUser(db.getUsername()); source.setPassword(db.getPassword());
        try (var c = source.getConnection(); var s = c.createStatement()) {
            c.setAutoCommit(false);
            s.execute(new ClassPathResource("db/seed/portfolio.sql").getContentAsString(StandardCharsets.UTF_8));
            s.execute("create table transpormap_private.tm_demo_reset_guard (marker text primary key)");
            s.execute("insert into transpormap_private.tm_demo_reset_guard values ('isolated-demo-test')");
            c.commit();
        }
    }

    @Test void restoresOnlyFixturesAndPreservesSubmittedIdempotencyRows() throws Exception {
        try (var c = source.getConnection(); var s = c.createStatement()) {
            s.execute("update transpormap_private.tm_alert set removed_at=now() where id='22000000-0000-4000-8000-000000000001'");
            s.execute("update transpormap_private.tm_account set state='SUSPENDED' where id='11000000-0000-4000-8000-000000000003'");
            s.execute("insert into transpormap_private.tm_refresh_session (id, account_id, absolute_expires_at) values ('55000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000003', now() + interval '7 days')");
            s.execute("""
                insert into transpormap_private.tm_alert
                  (id,author_id,client_report_id,idempotency_key,request_hash,title,description,category,impact,severity,location,observed_at,received_at,expires_at,photo_intent)
                select '33000000-0000-4000-8000-000000000001', author_id,
                  '44000000-0000-4000-8000-000000000001','offline-retry-key-123456',request_hash,
                  'Reporte temporal',description,category,impact,severity,location,observed_at,received_at,expires_at,'none'
                from transpormap_private.tm_alert where id='22000000-0000-4000-8000-000000000002'
                """);
            s.execute("""
                insert into transpormap_private.tm_alert
                  (id,author_id,client_report_id,idempotency_key,request_hash,title,description,category,impact,severity,location,observed_at,received_at,expires_at,photo_intent,removed_at)
                select '33000000-0000-4000-8000-000000000002', author_id,
                  '44000000-0000-4000-8000-000000000002','already-hidden-key-12345',request_hash,
                  'Alerta oculta',description,category,impact,severity,location,observed_at,received_at,expires_at,'none',now()
                from transpormap_private.tm_alert where id='22000000-0000-4000-8000-000000000002'
                """);
        }
        new DemoReset(source, true, "transpormap_demo_test", "isolated-demo-test").reset();
        try (var c = source.getConnection(); var s = c.createStatement(); var rs = s.executeQuery("""
            select (select state from transpormap_private.tm_account where id='11000000-0000-4000-8000-000000000003'),
                   (select removed_at is null from transpormap_private.tm_alert where id='22000000-0000-4000-8000-000000000001'),
                   (select count(*) from transpormap_private.tm_alert where idempotency_key='offline-retry-key-123456'),
                   (select removed_at is not null from transpormap_private.tm_alert where idempotency_key='offline-retry-key-123456'),
                   (select revoked_at is not null from transpormap_private.tm_refresh_session where id='55000000-0000-4000-8000-000000000001'),
                   (select removed_at is not null from transpormap_private.tm_alert where idempotency_key='already-hidden-key-12345')
            """)) {
            assertTrue(rs.next()); assertEquals("ACTIVE", rs.getString(1)); assertTrue(rs.getBoolean(2));
            assertEquals(1, rs.getInt(3)); assertTrue(rs.getBoolean(4)); assertTrue(rs.getBoolean(5)); assertTrue(rs.getBoolean(6));
        }
        try (var c = source.getConnection(); var s = c.createStatement()) {
            assertThrows(java.sql.SQLException.class, () -> s.execute("""
                insert into transpormap_private.tm_alert
                  (id,author_id,client_report_id,idempotency_key,request_hash,title,description,category,impact,severity,location,observed_at,received_at,expires_at,photo_intent)
                select '33000000-0000-4000-8000-000000000003',author_id,
                  '44000000-0000-4000-8000-000000000003',idempotency_key,request_hash,title,description,category,impact,severity,location,observed_at,received_at,expires_at,photo_intent
                from transpormap_private.tm_alert where idempotency_key='offline-retry-key-123456'
                """));
        }
    }

    @Test void rollsBackAllChangesWhenSeedingFails() throws Exception {
        try (var c = source.getConnection(); var s = c.createStatement()) {
            s.execute("update transpormap_private.tm_account set state='SUSPENDED' where id='11000000-0000-4000-8000-000000000003'");
            s.execute("drop table transpormap_private.tm_photo_content");
        }
        assertThrows(Exception.class, () -> new DemoReset(source, true, "transpormap_demo_test", "isolated-demo-test").reset());
        try (var c = source.getConnection(); var s = c.createStatement();
             var rs = s.executeQuery("select state, (select count(*) from transpormap_private.tm_moderation_decision) from transpormap_private.tm_account where id='11000000-0000-4000-8000-000000000003'")) {
            assertTrue(rs.next()); assertEquals("SUSPENDED", rs.getString(1)); assertEquals(0, rs.getInt(2));
        }
    }

    @Test void refusesMissingGuardAndDisabledConfigurationWithoutModifyingData() throws Exception {
        try (var c = source.getConnection(); var s = c.createStatement()) {
            s.execute("update transpormap_private.tm_account set state='SUSPENDED' where id='11000000-0000-4000-8000-000000000003'");
        }
        assertThrows(IllegalStateException.class, () -> new DemoReset(source, true, "transpormap_demo_test", "wrong-marker").reset());
        new DemoReset(source, false, "transpormap_demo_test", "isolated-demo-test").reset();
        try (var c = source.getConnection(); var s = c.createStatement();
             var rs = s.executeQuery("select state from transpormap_private.tm_account where id='11000000-0000-4000-8000-000000000003'")) {
            assertTrue(rs.next()); assertEquals("SUSPENDED", rs.getString(1));
        }
    }

    @Test void replayOfResetHiddenAlertConflictsAndNeverCreatesAnotherRow() throws Exception {
        UUID author = UUID.fromString("11000000-0000-4000-8000-000000000003");
        Instant received = Instant.now();
        var command = new CreateAlertCommand(UUID.randomUUID(), "Paso con reducción", "Un carril está bloqueado.",
                AlertCategory.ACCIDENT, RoadImpact.PARTIAL, Severity.MEDIUM, new GeoPoint(4.711, -74.072),
                received.minusSeconds(10), PhotoIntent.NONE, null, null, null);
        String key = "reset-replay-key-123456";
        try (var context = AccountRepositoryTestContext.open(source, 5)) {
            var repository = context.getBean(AlertRepository.class);
            UUID alert = repository.create(author, key, command, received).id();
            new DemoReset(source, true, "transpormap_demo_test", "isolated-demo-test").reset();
            assertThrows(AlertRepository.Conflict.class, () -> repository.create(author, key, command, received));
            assertTrue(repository.findVisible(author, alert).isEmpty());
            try (var c = source.getConnection(); var q = c.prepareStatement(
                    "select count(*) from transpormap_private.tm_alert where author_id=? and idempotency_key=?")) {
                q.setObject(1, author); q.setString(2, key);
                try (var result = q.executeQuery()) { assertTrue(result.next()); assertEquals(1, result.getInt(1)); }
            }
        }
    }

    @Test void resetAndConcurrentCreationSerializeWithoutDuplicateOrLostIdempotency() throws Exception {
        UUID author = UUID.fromString("11000000-0000-4000-8000-000000000003");
        Instant received = Instant.now();
        var command = new CreateAlertCommand(UUID.randomUUID(), "Paso intermitente", "Reducción por mantenimiento.",
                AlertCategory.ROADWORKS, RoadImpact.PARTIAL, Severity.MEDIUM, new GeoPoint(4.711, -74.072),
                received.minusSeconds(10), PhotoIntent.NONE, null, null, null);
        String key = "reset-race-key-123456";
        try (var context = AccountRepositoryTestContext.open(source, 5);
             var executor = Executors.newFixedThreadPool(2)) {
            var repository = context.getBean(AlertRepository.class);
            var start = new CountDownLatch(1);
            var creation = executor.submit(() -> { start.await(); return repository.create(author, key, command, received); });
            var resetting = executor.submit(() -> { start.await(); new DemoReset(source, true, "transpormap_demo_test", "isolated-demo-test").reset(); return null; });
            start.countDown();
            var result = creation.get(30, TimeUnit.SECONDS);
            resetting.get(30, TimeUnit.SECONDS);
            var visible = repository.findVisible(author, result.id()).isPresent();
            if (visible) assertEquals(result.id(), repository.create(author, key, command, received).id());
            else assertThrows(AlertRepository.Conflict.class, () -> repository.create(author, key, command, received));
            try (var c = source.getConnection(); var q = c.prepareStatement(
                    "select count(*) from transpormap_private.tm_alert where author_id=? and idempotency_key=?")) {
                q.setObject(1, author); q.setString(2, key);
                try (var rows = q.executeQuery()) { assertTrue(rows.next()); assertEquals(1, rows.getInt(1)); }
            }
        }
    }
}
