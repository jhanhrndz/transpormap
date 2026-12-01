package com.jhandev.transpormap.alert.photo;

import static org.junit.jupiter.api.Assertions.*;

import com.jhandev.transpormap.alert.persistence.PostgisInfrastructure;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.postgresql.ds.PGSimpleDataSource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import org.springframework.core.io.ClassPathResource;

@Testcontainers
class PostgresPhotoStorageIT {
    @Container private final PostgreSQLContainer database = new PostgreSQLContainer(DockerImageName.parse(
            "postgis/postgis@sha256:b2379049e1d7623127ec61ba802a44706109bf91c23ec76b8f323888fd037ed9")
            .asCompatibleSubstituteFor("postgres"));
    @TempDir Path directory;

    @Test void persistsUploadedBytesAndPreservesLegacyFiles() throws Exception {
        PostgisInfrastructure.connectAndMigrate(database.getJdbcUrl(),database.getUsername(),database.getPassword());
        var source = new PGSimpleDataSource();
        source.setUrl(database.getJdbcUrl()); source.setUser(database.getUsername()); source.setPassword(database.getPassword());
        var legacy = new LocalPhotoStorage(directory);
        String oldKey = legacy.save(new byte[] {1, 2, 3});
        var storage = new PostgresPhotoStorage(source, legacy);
        String key = storage.save(new byte[] {4, 5, 6});
        assertArrayEquals(new byte[] {4, 5, 6}, new PostgresPhotoStorage(source, legacy).read(key));
        assertArrayEquals(new byte[] {1, 2, 3}, storage.read(oldKey));
        storage.delete(key);
        assertThrows(java.io.IOException.class, () -> storage.read(key));
        assertTrue(Files.exists(directory.resolve(oldKey)));
    }

    @Test void seededPhotosAreIdempotentAndRestoredAfterMissingPayload() throws Exception {
        PostgisInfrastructure.connectAndMigrate(database.getJdbcUrl(),database.getUsername(),database.getPassword());
        var source = new PGSimpleDataSource();
        source.setUrl(database.getJdbcUrl()); source.setUser(database.getUsername()); source.setPassword(database.getPassword());
        var sql = new ClassPathResource("db/seed/portfolio.sql").getContentAsString(StandardCharsets.UTF_8);
        try (var connection = source.getConnection(); var statement = connection.createStatement()) {
            connection.setAutoCommit(false);
            statement.execute(sql);
            PortfolioPhotoSeeder.attach(connection, directory);
            PortfolioPhotoSeeder.attach(connection, directory);
            try (var result = statement.executeQuery("SELECT count(*) FROM transpormap_private.tm_photo_content")) {
                assertTrue(result.next()); assertEquals(PortfolioPhotoSeeder.samples().size(), result.getInt(1));
            }
            statement.executeUpdate("DELETE FROM transpormap_private.tm_photo_content");
            PortfolioPhotoSeeder.attach(connection, directory);
            try (var result = statement.executeQuery("SELECT count(*) FROM transpormap_private.tm_photo_content")) {
                assertTrue(result.next()); assertEquals(PortfolioPhotoSeeder.samples().size(), result.getInt(1));
            }
            connection.commit();
        }
    }
}
