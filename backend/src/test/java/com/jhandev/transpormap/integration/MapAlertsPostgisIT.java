package com.jhandev.transpormap.integration;

import static org.junit.jupiter.api.Assertions.*;

import com.jhandev.transpormap.alert.AlertSearch;
import com.jhandev.transpormap.alert.GeoPoint;
import com.jhandev.transpormap.alert.api.AlertApplicationService;
import com.jhandev.transpormap.alert.api.NearbyAlertService;
import com.jhandev.transpormap.alert.api.CorridorAlertService;
import com.jhandev.transpormap.alert.persistence.AlertRepository;
import com.jhandev.transpormap.alert.persistence.PostgisInfrastructure;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.postgresql.ds.PGSimpleDataSource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.security.oauth2.jwt.Jwt;
import static org.mockito.Mockito.*;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@Testcontainers
class MapAlertsPostgisIT {
    private static final DockerImageName IMAGE = DockerImageName.parse(
            "postgis/postgis@sha256:b2379049e1d7623127ec61ba802a44706109bf91c23ec76b8f323888fd037ed9")
            .asCompatibleSubstituteFor("postgres");
    @Container private final PostgreSQLContainer database = new PostgreSQLContainer(IMAGE);

    @Test void seededMapShowsAll36AndFiltersUseSameDataset() throws Exception {
        PostgisInfrastructure.connectAndMigrate(database.getJdbcUrl(),database.getUsername(),database.getPassword());
        var source=new PGSimpleDataSource();source.setUrl(database.getJdbcUrl());source.setUser(database.getUsername());source.setPassword(database.getPassword());
        try(var c=source.getConnection();var p=c.createStatement()) {
            c.setAutoCommit(false);
            p.execute(new ClassPathResource("db/seed/portfolio.sql").getContentAsString(StandardCharsets.UTF_8));
            c.commit();
        }
        try(var context=AccountRepositoryTestContext.open(source,5)) {
            var repo=context.getBean(AlertRepository.class);
            UUID viewer=UUID.fromString("11000000-0000-4000-8000-000000000003");
            var bounds=new AlertSearch.Bounds(-5,-80,13,-66);
            var now=Instant.now();
            var all=repo.map(viewer,new AlertSearch(bounds,null,null,null,null,null),now,500);
            assertEquals(36,all.total());assertEquals(36,all.items().size());
            var accidents=repo.map(viewer,new AlertSearch(bounds,null,null,"accident",null,null),now,500);
            assertEquals(3,accidents.total());
            assertTrue(accidents.items().stream().allMatch(a->a.category().equals("accident")));
            for(var entry : java.util.Map.of("accident",3,"freight_restriction",3,"full_closure",1,
                    "landslide_flood",8,"partial_closure",3,"poor_road",8,"roadworks",10).entrySet()) {
                assertEquals(entry.getValue().longValue(),repo.map(viewer,new AlertSearch(bounds,null,null,entry.getKey(),null,null),now,500).total(),entry.getKey());
            }
            assertEquals(36,repo.map(viewer,new AlertSearch(bounds,null,null,null,null,"active"),now,500).total());
            assertEquals(0,repo.map(viewer,new AlertSearch(bounds,null,null,null,null,"expired"),now,500).total());
            assertEquals(0,repo.map(viewer,new AlertSearch(bounds,null,null,null,null,"closed"),now,500).total());
            var limited=repo.map(viewer,new AlertSearch(bounds,null,null,null,null,null),now,20);
            assertEquals(36,limited.total());assertEquals(20,limited.items().size());
            var near=repo.map(viewer,new AlertSearch(bounds,new GeoPoint(10.984,-74.291),null,null,null,"active"),now,500);
            assertTrue(near.items().stream().anyMatch(a->a.title().contains("Pueblo Viejo")));
            var corridor=new AlertSearch.Corridor(new GeoPoint(10.98,-74.4),new GeoPoint(10.98,-74.2));
            var route=repo.map(viewer,new AlertSearch(bounds,null,corridor,null,null,"active"),now,500);
            assertTrue(route.items().stream().anyMatch(a->a.title().contains("Pueblo Viejo")));
            var accounts=mock(AccountRepository.class);
            when(accounts.findActive("urn:transpormap:local",viewer.toString()))
                    .thenReturn(Optional.of(new AccountRepository.Account(viewer,"Demo","USER")));
            var jwt=Jwt.withTokenValue("fixture").header("alg","none").claim("iss","urn:transpormap:local")
                    .subject(viewer.toString()).build();
            var clock=Clock.fixed(now,ZoneOffset.UTC);
            var feed=new AlertApplicationService(accounts,repo,clock);
            var first=feed.list(jwt,20);
            assertEquals(20,first.items().size());
            assertEquals(36,first.total());
            var ids=new ArrayList<>(first.items().stream().map(AlertApplicationService.View::id).toList());
            ids.addAll(feed.list(jwt,20,first.nextCursor()).items().stream().map(AlertApplicationService.View::id).toList());
            assertEquals(all.items().stream().map(AlertRepository.VisibleAlert::id).toList(),ids);
            for (var severity : java.util.List.of("low","medium","high","unknown")) {
                var filtered=repo.map(viewer,new AlertSearch(bounds,null,null,null,severity,"active"),now,500);
                var page=feed.list(jwt,100,null,null,severity,"active");
                assertEquals(filtered.total(),page.total(),severity);
                assertEquals(filtered.items().stream().map(AlertRepository.VisibleAlert::id).toList(),
                        page.items().stream().map(AlertApplicationService.View::id).toList(),severity);
            }
            var nearbyFeed=new NearbyAlertService(accounts,repo,clock).find(jwt,
                    new NearbyAlertService.Query(new GeoPoint(10.984,-74.291),null,null,"active",null,null,100));
            assertEquals(near.total(),nearbyFeed.total());
            assertEquals(near.items().stream().map(AlertRepository.VisibleAlert::id).toList(),
                    nearbyFeed.items().stream().map(AlertApplicationService.View::id).toList());
            var corridorFeed=new CorridorAlertService(accounts,repo,clock).find(jwt,
                    new CorridorAlertService.Query(corridor.start(),corridor.end(),null,null,"active",null,100));
            assertEquals(route.total(),corridorFeed.total());
            assertEquals(route.items().stream().map(AlertRepository.VisibleAlert::id).toList(),
                    corridorFeed.items().stream().map(AlertApplicationService.View::id).toList());
        }
    }
}
