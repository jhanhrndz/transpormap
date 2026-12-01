package com.jhandev.transpormap.integration;

import static org.junit.jupiter.api.Assertions.*;

import com.jhandev.transpormap.alert.AlertCategory;
import com.jhandev.transpormap.alert.ConfirmationRules;
import com.jhandev.transpormap.alert.CreateAlertCommand;
import com.jhandev.transpormap.alert.GeoPoint;
import com.jhandev.transpormap.alert.PhotoIntent;
import com.jhandev.transpormap.alert.RoadImpact;
import com.jhandev.transpormap.alert.Severity;
import com.jhandev.transpormap.alert.persistence.AlertRepository;
import com.jhandev.transpormap.alert.persistence.ConfirmationRepository;
import com.jhandev.transpormap.alert.persistence.PostgisInfrastructure;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.postgresql.ds.PGSimpleDataSource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@Testcontainers
class AlertLifecycleIT {
    private static final Instant NOW = Instant.parse("2026-01-01T10:00:00Z");
    private static final DockerImageName IMAGE = DockerImageName.parse(
            "postgis/postgis@sha256:b2379049e1d7623127ec61ba802a44706109bf91c23ec76b8f323888fd037ed9")
            .asCompatibleSubstituteFor("postgres");
    @Container private final PostgreSQLContainer database = new PostgreSQLContainer(IMAGE);

    @Test
    void expirationPreservesHistoryAndCloseSerializesWithVoting() throws Exception {
        PostgisInfrastructure.connectAndMigrate(database.getJdbcUrl(), database.getUsername(), database.getPassword());
        var data = new PGSimpleDataSource();
        data.setUrl(database.getJdbcUrl());
        data.setUser(database.getUsername());
        data.setPassword(database.getPassword());
        UUID owner = account(data, "USER");
        UUID voter = account(data, "USER");
        UUID secondVoter = account(data, "USER");
        UUID admin = account(data, "ADMIN");

        try (var persistence = AccountRepositoryTestContext.open(data, 15, Clock.fixed(NOW, ZoneOffset.UTC))) {
            var alerts = persistence.getBean(AlertRepository.class);
            var confirmations = persistence.getBean(ConfirmationRepository.class);
            var tx = new TransactionTemplate(persistence.getBean(PlatformTransactionManager.class));
            UUID current = publish(alerts, owner, NOW);
            UUID overdue = publish(alerts, owner, NOW.minusSeconds(24 * 60 * 60));
            UUID deadline = publish(alerts, owner, NOW);
            UUID hidden = publish(alerts, owner, NOW.minusSeconds(24 * 60 * 60));
            UUID legacy = publish(alerts, owner, NOW.minusSeconds(24 * 60 * 60));
            try (var connection = data.getConnection(); var statement = connection.prepareStatement(
                    "update transpormap_private.tm_alert set expires_at = ? where id = ?")) {
                statement.setObject(1, NOW.atOffset(ZoneOffset.UTC));
                statement.setObject(2, deadline);
                assertEquals(1, statement.executeUpdate());
            }
            try (var connection = data.getConnection(); var statement = connection.prepareStatement(
                    "update transpormap_private.tm_alert set closed_at = ?, removed_at = ? where id = ?")) {
                statement.setObject(1, NOW.atOffset(ZoneOffset.UTC));
                statement.setObject(2, null);
                statement.setObject(3, legacy);
                assertEquals(1, statement.executeUpdate());
                statement.setObject(1, null);
                statement.setObject(2, NOW.atOffset(ZoneOffset.UTC));
                statement.setObject(3, hidden);
                assertEquals(1, statement.executeUpdate());
            }
            assertThrows(AlertRepository.ClosureForbidden.class, () -> alerts.close(voter, current));
            assertThrows(AlertRepository.ClosureExpired.class, () -> alerts.close(owner, overdue));
            assertThrows(AlertRepository.ClosureExpired.class, () -> alerts.close(owner, deadline));
            assertTrue(alerts.close(owner, hidden).isEmpty());
            assertNull(alerts.close(owner, legacy).orElseThrow().closureReason());
            assertEquals(2, alerts.markExpired(NOW));
            assertEquals(0, alerts.markExpired(NOW));
            try (var connection = data.getConnection(); var statement = connection.prepareStatement("""
                    select count(*) from transpormap_private.tm_alert
                    where expired_at = expires_at and closed_at is null and removed_at is null
                    """); var result = statement.executeQuery()) {
                assertTrue(result.next());
                assertEquals(2, result.getInt(1));
            }
            assertEquals(0, alerts.countConfirmedOwnAlerts(owner));
            confirmations.put(voter, current, ConfirmationRules.Choice.STILL_ACTIVE);
            confirmations.put(secondVoter, current, ConfirmationRules.Choice.STILL_ACTIVE);
            assertEquals(1, alerts.countConfirmedOwnAlerts(owner));
            confirmations.delete(voter, current);
            assertEquals(1, alerts.countConfirmedOwnAlerts(owner));
            confirmations.put(secondVoter, current, ConfirmationRules.Choice.NO_LONGER_ACTIVE);
            assertEquals(0, alerts.countConfirmedOwnAlerts(owner));

            var lockHeld = new CountDownLatch(1);
            var release = new CountDownLatch(1);
            var voteStarted = new CountDownLatch(1);
            try (var pool = Executors.newFixedThreadPool(2)) {
                var close = pool.submit(() -> tx.execute(status -> {
                    var closed = alerts.close(admin, current).orElseThrow();
                    lockHeld.countDown();
                    await(release);
                    return closed;
                }));
                try {
                    await(lockHeld);
                    var vote = pool.submit(() -> {
                        voteStarted.countDown();
                        return confirmations.put(voter, current, ConfirmationRules.Choice.STILL_ACTIVE);
                    });
                    await(voteStarted);
                    release.countDown();
                    assertEquals("admin_closed", close.get(10, TimeUnit.SECONDS).closureReason());
                    var conflict = assertThrows(ExecutionException.class, () -> vote.get(10, TimeUnit.SECONDS));
                    assertInstanceOf(IllegalArgumentException.class, conflict.getCause());
                } finally {
                    release.countDown();
                }
            }
            var repeated = alerts.close(owner, current).orElseThrow();
            assertEquals(NOW, repeated.closedAt());
            assertEquals("admin_closed", repeated.closureReason());
            assertEquals(0, repeated.stillActiveCount());
            try (var connection = data.getConnection(); var statement = connection.prepareStatement("""
                    select closed_by, expired_at from transpormap_private.tm_alert where id = ?
                    """)) {
                statement.setObject(1, current);
                try (var row = statement.executeQuery()) {
                    assertTrue(row.next());
                    assertEquals(admin, row.getObject("closed_by", UUID.class));
                    assertNull(row.getObject("expired_at", OffsetDateTime.class));
                }
            }
            UUID ownerClosed = publish(alerts, owner, NOW);
            var voteHeld = new CountDownLatch(1);
            var releaseVote = new CountDownLatch(1);
            var closeStarted = new CountDownLatch(1);
            try (var pool = Executors.newFixedThreadPool(2)) {
                var vote = pool.submit(() -> tx.execute(status -> {
                    var confirmation = confirmations.put(voter, ownerClosed, ConfirmationRules.Choice.STILL_ACTIVE);
                    voteHeld.countDown();
                    await(releaseVote);
                    return confirmation;
                }));
                try {
                    await(voteHeld);
                    var close = pool.submit(() -> {
                        closeStarted.countDown();
                        return alerts.close(owner, ownerClosed).orElseThrow();
                    });
                    await(closeStarted);
                    releaseVote.countDown();
                    assertEquals(ConfirmationRules.Choice.STILL_ACTIVE, vote.get(10, TimeUnit.SECONDS).choice());
                    var closed = close.get(10, TimeUnit.SECONDS);
                    assertEquals("author_closed", closed.closureReason());
                    assertEquals(1, closed.stillActiveCount());
                } finally {
                    releaseVote.countDown();
                }
            }
            assertEquals(1, alerts.countConfirmedOwnAlerts(owner));
            tx.executeWithoutResult(status -> {
                alerts.lockForModeration(ownerClosed).orElseThrow();
                alerts.setHiddenAt(ownerClosed, NOW);
            });
            assertEquals(0, alerts.countConfirmedOwnAlerts(owner));
        }
    }

    private static UUID publish(AlertRepository alerts, UUID owner, Instant observedAt) throws SQLException {
        UUID clientId = UUID.randomUUID();
        return alerts.create(owner, clientId.toString(), new CreateAlertCommand(clientId, "Alerta de demostración",
                "Hay maquinaria en la vía.", AlertCategory.ACCIDENT, RoadImpact.PARTIAL, Severity.MEDIUM,
                new GeoPoint(4.711, -74.072), observedAt, PhotoIntent.NONE, null, null, null), NOW).id();
    }

    private static UUID account(PGSimpleDataSource data, String role) throws SQLException {
        UUID id = UUID.randomUUID();
        try (var connection = data.getConnection(); var statement = connection.prepareStatement("""
                insert into transpormap_private.tm_account (id, issuer, subject, alias, state, role)
                values (?, 'issuer', ?, 'Demo', 'ACTIVE', ?)
                """)) {
            statement.setObject(1, id);
            statement.setString(2, id.toString());
            statement.setString(3, role);
            statement.executeUpdate();
        }
        return id;
    }

    private static void await(CountDownLatch latch) {
        try {
            assertTrue(latch.await(10, TimeUnit.SECONDS), "La operación concurrente no alcanzó el punto esperado");
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw new AssertionError(exception);
        }
    }
}
