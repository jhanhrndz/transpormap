package com.jhandev.transpormap.integration;

import static org.junit.jupiter.api.Assertions.*;

import com.jhandev.transpormap.alert.*;
import com.jhandev.transpormap.alert.persistence.PostgisInfrastructure;
import com.jhandev.transpormap.alert.persistence.AlertRepository;
import org.junit.jupiter.api.AfterEach;
import org.springframework.context.ConfigurableApplicationContext;
import java.sql.SQLException;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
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

    @Test void appliesGeodesicAndViewportBoundariesThroughTheSharedSpatialQuery() throws Exception {
        PostgisInfrastructure.connectAndMigrate(database.getJdbcUrl(),database.getUsername(),database.getPassword());
        var source=new PGSimpleDataSource();source.setUrl(database.getJdbcUrl());source.setUser(database.getUsername());source.setPassword(database.getPassword());
        persistence = AccountRepositoryTestContext.open(source, 10);
        var repo = persistence.getBean(AlertRepository.class);
        UUID owner=UUID.randomUUID();
        try(var c=source.getConnection();var p=c.prepareStatement("INSERT INTO transpormap_private.tm_account VALUES (?, 'issuer','subject','Demo','ACTIVE','USER')")) {
            p.setObject(1,owner);p.executeUpdate();
        }
        Instant now=Instant.parse("2026-01-01T12:00:00Z");
        GeoPoint center=new GeoPoint(4.7,-74.1);
        var insideRadius = project(source, center, 19_999, Math.PI / 2);
        var outsideRadius = project(source, center, 20_001, Math.PI / 2);
        UUID near=repo.create(owner,"nearby-key-0000001",alert(insideRadius,now),now).id();
        UUID far=repo.create(owner,"nearby-key-0000002",alert(outsideRadius,now),now).id();
        UUID closed=repo.create(owner,"nearby-key-0000003",alert(center,now),now).id();
        UUID removed=repo.create(owner,"nearby-key-0000004",alert(center,now),now).id();
        UUID expired=repo.create(owner,"nearby-key-0000005",alert(center,now.minusSeconds(90000)),now).id();
        var corridor = new AlertSearch.Corridor(new GeoPoint(0, -74.5), new GeoPoint(0, -74.1));
        var midpoint = new GeoPoint(0, -74.3);
        UUID insideCorridor = repo.create(owner, "nearby-key-0000006", alert(project(source, midpoint, 999, 0), now), now).id();
        repo.create(owner, "nearby-key-0000007", alert(project(source, midpoint, 1_001, 0), now), now);
        try(var c=source.getConnection();var p=c.prepareStatement("UPDATE transpormap_private.tm_alert SET closed_at=? WHERE id=?")) {
            p.setObject(1,now.atOffset(java.time.ZoneOffset.UTC));p.setObject(2,closed);p.executeUpdate();
        }
        try(var c=source.getConnection();var p=c.prepareStatement("UPDATE transpormap_private.tm_alert SET removed_at=? WHERE id=?")) {
            p.setObject(1,now.atOffset(java.time.ZoneOffset.UTC));p.setObject(2,removed);p.executeUpdate();
        }
        var nearQuery = new AlertSearch(AlertSearch.WORLD, center, null, "accident", "high", "active");
        assertEquals(Set.of(near), ids(repo.map(owner, nearQuery, now, 25)));
        assertEquals(Set.of(near, far), ids(repo.map(owner,
                new AlertSearch(AlertSearch.WORLD, center, null, null, null, "active", 20_002), now, 25)));
        assertEquals(Set.of(expired), ids(repo.map(owner,
                new AlertSearch(AlertSearch.WORLD, center, null, null, null, "expired"), now, 25)));
        assertEquals(Set.of(closed), ids(repo.map(owner,
                new AlertSearch(AlertSearch.WORLD, center, null, null, null, "closed"), now, 25)));
        assertTrue(repo.map(owner,
                new AlertSearch(AlertSearch.WORLD, center, null, "poor_road", "high", "active"), now, 25).items().isEmpty());
        assertTrue(repo.map(owner,
                new AlertSearch(AlertSearch.WORLD, center, null, "accident", "low", "active"), now, 25).items().isEmpty());
        assertEquals(Set.of(insideCorridor), ids(repo.map(owner,
                new AlertSearch(AlertSearch.WORLD, null, corridor, null, null, "active"), now, 25)));

        var edge = new AlertSearch.Bounds(insideRadius.latitude() - 0.01, insideRadius.longitude() - 0.01,
                insideRadius.latitude() + 0.01, insideRadius.longitude());
        assertEquals(List.of(near), repo.map(owner, new AlertSearch(edge, null, null, null, null, "active"), now, 25)
                .items().stream().map(AlertRepository.VisibleAlert::id).toList());
        try(var c=source.getConnection();var p=c.prepareStatement("UPDATE transpormap_private.tm_account SET state='SUSPENDED' WHERE id=?")) {
            p.setObject(1,owner);p.executeUpdate();
        }
        assertThrows(AlertRepository.Unavailable.class, () -> repo.map(owner, nearQuery, now, 25));
    }

    private static Set<UUID> ids(AlertRepository.MapResult result) {
        assertEquals(result.total(), result.items().size());
        return result.items().stream().map(AlertRepository.VisibleAlert::id).collect(Collectors.toSet());
    }

    private static GeoPoint project(PGSimpleDataSource source, GeoPoint origin, double meters, double radians) throws SQLException {
        try (var connection = source.getConnection()) {
            try (var statement = connection.createStatement()) {
                statement.execute("""
                        select pg_catalog.set_config('search_path', format('pg_catalog,%I', n.nspname), false)
                        from pg_catalog.pg_extension e join pg_catalog.pg_namespace n on n.oid = e.extnamespace
                        where e.extname = 'postgis'
                        """);
            }
            try (var statement = connection.prepareStatement("""
                    select ST_Y(point), ST_X(point) from (
                        select ST_Project(ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography, ?, ?)::geometry point
                    ) projection
                    """)) {
                statement.setDouble(1, origin.longitude());
                statement.setDouble(2, origin.latitude());
                statement.setDouble(3, meters);
                statement.setDouble(4, radians);
                try (var result = statement.executeQuery()) {
                    assertTrue(result.next());
                    return new GeoPoint(result.getDouble(1), result.getDouble(2));
                }
            }
        }
    }

    private static CreateAlertCommand alert(GeoPoint point,Instant observed) {
        return new CreateAlertCommand(UUID.randomUUID(),"Alerta demo","Descripción sintética",AlertCategory.ACCIDENT,
                RoadImpact.CLOSED,Severity.HIGH,point,observed,PhotoIntent.NONE,null,null,null);
    }
}
