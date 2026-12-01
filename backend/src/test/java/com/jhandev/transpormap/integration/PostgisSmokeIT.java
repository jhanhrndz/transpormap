package com.jhandev.transpormap.integration;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.sql.DriverManager;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@Testcontainers
class PostgisSmokeIT {
    // Docker Hub postgis/postgis:17-3.7 multi-platform digest, verified 2026-11-19.
    private static final DockerImageName IMAGE = DockerImageName.parse(
            "postgis/postgis@sha256:b2379049e1d7623127ec61ba802a44706109bf91c23ec76b8f323888fd037ed9")
            .asCompatibleSubstituteFor("postgres");

    @Container
    private static final PostgreSQLContainer DATABASE = new PostgreSQLContainer(IMAGE);

    @Test
    void providesPostgisAndWgs84Geometry() throws Exception {
        try (var connection = DriverManager.getConnection(
                    DATABASE.getJdbcUrl(), DATABASE.getUsername(), DATABASE.getPassword());
             var query = connection.createStatement()) {
            String spatialSchema;
            try (var extension=query.executeQuery("SELECT quote_ident(n.nspname) FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='postgis'")) {
                assertTrue(extension.next()); spatialSchema=extension.getString(1);
            }
            try (var result=query.executeQuery("""
                     SELECT %1$s.PostGIS_Full_Version(), %1$s.ST_X(point), %1$s.ST_Y(point), %1$s.ST_SRID(point)
                     FROM (SELECT %1$s.ST_SetSRID(%1$s.ST_MakePoint(-74.80, 10.99), 4326) AS point) p
                     """.formatted(spatialSchema))) {
                assertTrue(result.next());
                assertTrue(result.getString(1).contains("POSTGIS"));
                assertEquals(-74.80, result.getDouble(2), 0.0000001);
                assertEquals(10.99, result.getDouble(3), 0.0000001);
                assertEquals(4326, result.getInt(4));
            }
        }
    }
}
