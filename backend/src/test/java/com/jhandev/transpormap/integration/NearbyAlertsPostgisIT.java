package com.jhandev.transpormap.integration;

import static org.junit.jupiter.api.Assertions.*;

import com.jhandev.transpormap.alert.*;
import com.jhandev.transpormap.alert.persistence.PostgisInfrastructure;
import com.jhandev.transpormap.alert.persistence.AlertRepository;
import org.junit.jupiter.api.AfterEach;
import org.springframework.context.ConfigurableApplicationContext;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.postgresql.ds.PGSimpleDataSource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@Testcontainers
class NearbyAlertsPostgisIT {
    private static final DockerImageName IMAGE=DockerImageName.parse(
            "postgis/postgis@sha256:b2379049e1d7623127ec61ba802a44706109bf91c23ec76b8f323888fd037ed9")
            .asCompatibleSubstituteFor("postgres");
    @Container private final PostgreSQLContainer database=new PostgreSQLContainer(IMAGE);
    private ConfigurableApplicationContext persistence;

    @AfterEach
    void closePersistence() {
        if (persistence != null) persistence.close();
    }

    @Test void findsOnlyActiveVisibleAlertsWithinMetersAndRequiresActiveAccount() throws Exception {
        PostgisInfrastructure.connectAndMigrate(database.getJdbcUrl(),database.getUsername(),database.getPassword());
        var source=new PGSimpleDataSource();source.setUrl(database.getJdbcUrl());source.setUser(database.getUsername());source.setPassword(database.getPassword());
        persistence = AccountRepositoryTestContext.open(source);
        var repo = persistence.getBean(AlertRepository.class);
        UUID owner=UUID.randomUUID();
        try(var c=source.getConnection();var p=c.prepareStatement("INSERT INTO transpormap_private.tm_account VALUES (?, 'issuer','subject','Demo','ACTIVE','USER')")) {
            p.setObject(1,owner);p.executeUpdate();
        }
        Instant now=Instant.parse("2026-01-01T12:00:00Z");
        GeoPoint center=new GeoPoint(0,0);
        UUID near=repo.create(owner,"nearby-key-0000001",alert(new GeoPoint(0,0.179),now),now).id();
        repo.create(owner,"nearby-key-0000002",alert(new GeoPoint(0,0.181),now),now);
        UUID closed=repo.create(owner,"nearby-key-0000003",alert(center,now),now).id();
        UUID removed=repo.create(owner,"nearby-key-0000004",alert(center,now),now).id();
        UUID expired=repo.create(owner,"nearby-key-0000005",alert(center,now.minusSeconds(90000)),now).id();
        try(var c=source.getConnection();var p=c.prepareStatement("UPDATE transpormap_private.tm_alert SET closed_at=? WHERE id=?")) {
            p.setObject(1,now.atOffset(java.time.ZoneOffset.UTC));p.setObject(2,closed);p.executeUpdate();
        }
        try(var c=source.getConnection();var p=c.prepareStatement("UPDATE transpormap_private.tm_alert SET removed_at=? WHERE id=?")) {
            p.setObject(1,now.atOffset(java.time.ZoneOffset.UTC));p.setObject(2,removed);p.executeUpdate();
        }
        var found=repo.nearby(owner,center,20000,now,25,null,null);
        assertEquals(1,found.size());assertEquals(near,found.getFirst().id());
        assertEquals(1,repo.nearby(owner,center,20000,now,25,null,null,"accident","high").size());
        assertTrue(repo.nearby(owner,center,20000,now,25,null,null,"poor_road","high").isEmpty());
        assertTrue(repo.nearby(owner,center,20000,now,25,null,null,"accident","low").isEmpty());
        assertFalse(repo.listVisible(owner,25,null,null,"accident","high").isEmpty());
        assertTrue(repo.listVisible(owner,25,null,null,"poor_road","high").isEmpty());
        assertNotEquals(expired,found.getFirst().id());
        try(var c=source.getConnection();var p=c.prepareStatement("UPDATE transpormap_private.tm_account SET state='SUSPENDED' WHERE id=?")) {
            p.setObject(1,owner);p.executeUpdate();
        }
        assertThrows(RuntimeException.class,()->repo.nearby(owner,center,20000,now,25,null,null));
    }

    private static CreateAlertCommand alert(GeoPoint point,Instant observed) {
        return new CreateAlertCommand(UUID.randomUUID(),"Alerta demo","Descripción sintética",AlertCategory.ACCIDENT,
                RoadImpact.CLOSED,Severity.HIGH,point,observed,PhotoIntent.NONE,null,null,null);
    }
}
