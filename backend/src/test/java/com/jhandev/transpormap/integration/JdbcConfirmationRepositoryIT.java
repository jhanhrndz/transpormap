package com.jhandev.transpormap.integration;

import static org.junit.jupiter.api.Assertions.*;

import com.jhandev.transpormap.alert.*;
import com.jhandev.transpormap.alert.persistence.JdbcConfirmationRepository;
import com.jhandev.transpormap.alert.persistence.PostgisInfrastructure;
import com.jhandev.transpormap.alert.persistence.AlertRepository;
import org.junit.jupiter.api.AfterEach;
import org.springframework.context.ConfigurableApplicationContext;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.Test;
import org.postgresql.ds.PGSimpleDataSource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@Testcontainers
class JdbcConfirmationRepositoryIT {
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
        persistence = AccountRepositoryTestContext.open(data);
        var alerts = persistence.getBean(AlertRepository.class);
        UUID author=UUID.randomUUID(), voter=UUID.randomUUID();
        try (var c=data.getConnection(); var p=c.prepareStatement(
                "INSERT INTO transpormap_private.tm_account VALUES (?, 'issuer', ?, 'Demo', 'ACTIVE', 'USER')")) {
            for (UUID id : new UUID[]{author,voter}) { p.setObject(1,id); p.setString(2,id.toString()); p.executeUpdate(); }
        }
        Instant now=Instant.parse("2026-01-01T10:00:00Z");
        var alert=alerts.create(author,"confirmation-key-123",new CreateAlertCommand(UUID.randomUUID(),"Alerta demo",
                "Descripción sintética",AlertCategory.ACCIDENT,RoadImpact.CLOSED,Severity.HIGH,
                new GeoPoint(10.99,-74.8),now,PhotoIntent.NONE,null,null,null),now);
        Instant precise=now.plusNanos(123456789);
        var repository=new JdbcConfirmationRepository(data,Clock.fixed(precise,ZoneOffset.UTC));
        var first=repository.put(voter,alert.id(),ConfirmationRules.Choice.STILL_ACTIVE);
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
        assertThrows(JdbcConfirmationRepository.Forbidden.class,()->repository.delete(voter,alert.id()));
        assertThrows(JdbcConfirmationRepository.Forbidden.class,()->repository.findMine(voter,alert.id()));
    }
}
