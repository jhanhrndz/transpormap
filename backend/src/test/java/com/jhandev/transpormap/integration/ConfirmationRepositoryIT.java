package com.jhandev.transpormap.integration;

import static org.junit.jupiter.api.Assertions.*;

import com.jhandev.transpormap.alert.*;
import com.jhandev.transpormap.alert.persistence.ConfirmationRepository;
import com.jhandev.transpormap.alert.persistence.PostgisInfrastructure;
import com.jhandev.transpormap.alert.persistence.AlertRepository;
import org.junit.jupiter.api.AfterEach;
import org.springframework.context.ConfigurableApplicationContext;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.Test;
import org.postgresql.ds.PGSimpleDataSource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@Testcontainers
class ConfirmationRepositoryIT {
    private static final DockerImageName IMAGE = DockerImageName.parse(
            "postgis/postgis@sha256:b2379049e1d7623127ec61ba802a44706109bf91c23ec76b8f323888fd037ed9")
            .asCompatibleSubstituteFor("postgres");
    @Container private final PostgreSQLContainer database = new PostgreSQLContainer(IMAGE);
    private ConfigurableApplicationContext persistence;

    @AfterEach
    void closePersistence() {
        if (persistence != null) persistence.close();
    }

    @Test
    void confirmedVoteIsUniqueIdempotentReversibleAndAuthorizationIsRechecked() throws Exception {
        PostgisInfrastructure.connectAndMigrate(database.getJdbcUrl(), database.getUsername(), database.getPassword());
        var data = new PGSimpleDataSource(); data.setUrl(database.getJdbcUrl());
        data.setUser(database.getUsername()); data.setPassword(database.getPassword());
        Instant now=Instant.parse("2026-01-01T10:00:00Z");
        Instant precise=now.plusNanos(123456789);
        var clock = Clock.fixed(precise, ZoneOffset.UTC);
        persistence = AccountRepositoryTestContext.open(data, 5, clock);
        var alerts = persistence.getBean(AlertRepository.class);
        UUID author=UUID.randomUUID(), voter=UUID.randomUUID();
        try (var c=data.getConnection(); var p=c.prepareStatement(
                "INSERT INTO transpormap_private.tm_account VALUES (?, 'issuer', ?, 'Demo', 'ACTIVE', 'USER')")) {
            for (UUID id : new UUID[]{author,voter}) { p.setObject(1,id); p.setString(2,id.toString()); p.executeUpdate(); }
        }
        var alert=alerts.create(author,"confirmation-key-123",new CreateAlertCommand(UUID.randomUUID(),"Alerta demo",
                "Descripción sintética",AlertCategory.ACCIDENT,RoadImpact.CLOSED,Severity.HIGH,
                new GeoPoint(10.99,-74.8),now,PhotoIntent.NONE,null,null,null),now);
        var repository=persistence.getBean(ConfirmationRepository.class);
        ConfirmationRules.Confirmation first;
        try (var pool = Executors.newFixedThreadPool(2)) {
            var ready = new CountDownLatch(2);
            Callable<ConfirmationRules.Confirmation> confirm = () -> {
                ready.countDown();
                ready.await();
                return repository.put(voter, alert.id(), ConfirmationRules.Choice.STILL_ACTIVE);
            };
            var a = pool.submit(confirm);
            var b = pool.submit(confirm);
            first = a.get();
            assertEquals(first, b.get());
        }
        assertEquals(now.plusNanos(123457000), first.confirmedAt());
        assertEquals(first,repository.findMine(voter,alert.id()).confirmation().orElseThrow());
        assertFalse(repository.findMine(voter,alert.id()).isAuthor());
        assertTrue(repository.findMine(author,alert.id()).confirmation().isEmpty());
        assertTrue(repository.findMine(author,alert.id()).isAuthor());
        assertEquals(first,repository.put(voter,alert.id(),ConfirmationRules.Choice.STILL_ACTIVE));
        var view=alerts.findVisible(voter,alert.id()).orElseThrow();
        assertEquals(1,view.stillActiveCount()); assertEquals(0,view.noLongerActiveCount());
        assertEquals(first.confirmedAt(),view.latestConfirmationAt());
        assertThrows(IllegalArgumentException.class,()->repository.put(author,alert.id(),ConfirmationRules.Choice.STILL_ACTIVE));
        try (var pool=Executors.newFixedThreadPool(2)) {
            var a=pool.submit(()->repository.put(voter,alert.id(),ConfirmationRules.Choice.STILL_ACTIVE));
            var b=pool.submit(()->repository.put(voter,alert.id(),ConfirmationRules.Choice.STILL_ACTIVE));
            assertEquals(first,a.get()); assertEquals(first,b.get());
        }
        try (var pool=Executors.newFixedThreadPool(2)) {
            var a=pool.submit(()->repository.put(voter,alert.id(),ConfirmationRules.Choice.NO_LONGER_ACTIVE));
            var b=pool.submit(()->repository.put(voter,alert.id(),ConfirmationRules.Choice.STILL_ACTIVE));
            assertNotNull(a.get()); assertNotNull(b.get());
        }
        var afterRace=alerts.findVisible(voter,alert.id()).orElseThrow();
        assertEquals(1,afterRace.stillActiveCount()+afterRace.noLongerActiveCount());
        try (var c=data.getConnection(); var p=c.prepareStatement("SELECT count(*) FROM transpormap_private.tm_confirmation WHERE alert_id=?")) {
            p.setObject(1,alert.id()); try(var r=p.executeQuery()){assertTrue(r.next());assertEquals(1,r.getInt(1));}
        }
        try (var c=data.getConnection(); var p=c.prepareStatement("UPDATE transpormap_private.tm_alert SET closed_at=? WHERE id=?")) {
            p.setObject(1,now.atOffset(ZoneOffset.UTC));p.setObject(2,alert.id());p.executeUpdate();
        }
        var current=repository.put(voter,alert.id(),afterRace.stillActiveCount()==1
                ? ConfirmationRules.Choice.STILL_ACTIVE : ConfirmationRules.Choice.NO_LONGER_ACTIVE);
        assertNotNull(current);
        var opposite=afterRace.stillActiveCount()==1
                ? ConfirmationRules.Choice.NO_LONGER_ACTIVE : ConfirmationRules.Choice.STILL_ACTIVE;
        assertThrows(IllegalArgumentException.class,()->repository.put(voter,alert.id(),opposite));
        repository.delete(voter,alert.id());
        assertTrue(repository.findMine(voter,alert.id()).confirmation().isEmpty());
        try (var c=data.getConnection(); var p=c.prepareStatement("UPDATE transpormap_private.tm_account SET state='SUSPENDED' WHERE id=?")) {
            p.setObject(1,voter);p.executeUpdate();
        }
        assertThrows(ConfirmationRepository.Forbidden.class,()->repository.delete(voter,alert.id()));
        assertThrows(ConfirmationRepository.Forbidden.class,()->repository.findMine(voter,alert.id()));
    }
}
