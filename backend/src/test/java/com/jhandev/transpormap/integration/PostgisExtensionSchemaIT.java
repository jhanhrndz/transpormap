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
class PostgisExtensionSchemaIT {
    private static final DockerImageName IMAGE=DockerImageName.parse(
            "postgis/postgis@sha256:b2379049e1d7623127ec61ba802a44706109bf91c23ec76b8f323888fd037ed9")
            .asCompatibleSubstituteFor("postgres");
    @Container private final PostgreSQLContainer database=new PostgreSQLContainer(IMAGE);
    private ConfigurableApplicationContext persistence;

    @AfterEach
    void closePersistence() {
        if (persistence != null) persistence.close();
    }

    @Test void installsPostgisInExtensionsWhenNotPresent() throws Exception { testMigration(true,"extensions"); }
    @Test void preservesPostgisAlreadyInstalledInPublic() throws Exception { testMigration(false,"public"); }

    private void testMigration(boolean removeExtension,String expectedSchema) throws Exception {
        var source=new PGSimpleDataSource(); source.setUrl(database.getJdbcUrl());
        source.setUser(database.getUsername()); source.setPassword(database.getPassword());
        if (removeExtension) {
            try (var connection=source.getConnection();var statement=connection.createStatement()) {
                statement.execute("DROP EXTENSION IF EXISTS postgis CASCADE");
            }
        }
        PostgisInfrastructure.connectAndMigrate(database.getJdbcUrl(),database.getUsername(),database.getPassword());
        persistence = AccountRepositoryTestContext.open(source);
        var repo = persistence.getBean(AlertRepository.class);
        UUID author=UUID.randomUUID();
        try (var connection=source.getConnection();var statement=connection.createStatement();
             var result=statement.executeQuery("SELECT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='postgis'")) {
            assertTrue(result.next()); assertEquals(expectedSchema,result.getString(1));
        }
        try (var connection=source.getConnection();var p=connection.prepareStatement(
                "INSERT INTO transpormap_private.tm_account VALUES (?, 'https://issuer.example.test','subject','Demo','ACTIVE','USER')")) {
            p.setObject(1,author); p.executeUpdate();
        }
        var instant=Instant.parse("2026-01-01T10:00:00Z");
        var command=new CreateAlertCommand(UUID.randomUUID(),"Alerta demo","Descripción sintética",AlertCategory.ACCIDENT,
                RoadImpact.CLOSED,Severity.UNKNOWN,new GeoPoint(10.99,-74.8),instant,PhotoIntent.NONE,null,null,null);
        var created=repo.create(author,UUID.randomUUID().toString(),command,instant);
        var returned=repo.findVisible(author,created.id()).orElseThrow();
        assertEquals(10.99,returned.location().latitude(),0.0000001);
        assertEquals(-74.8,returned.location().longitude(),0.0000001);
    }
}
