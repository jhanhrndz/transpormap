package com.jhandev.transpormap.alert.persistence;

import org.flywaydb.core.Flyway;
import org.postgresql.ds.PGSimpleDataSource;
import com.jhandev.transpormap.alert.api.PostgresUrlPolicy;

/** Explicitly initialized only after the target database has been selected. */
public final class PostgisInfrastructure {
    private PostgisInfrastructure() {}

    public static void connectAndMigrate(String jdbcUrl, String user, String password) {
        PostgresUrlPolicy.validate(jdbcUrl);
        if (jdbcUrl == null || !jdbcUrl.startsWith("jdbc:postgresql://") || user == null || user.isBlank()
                || password == null) {
            throw new IllegalArgumentException("Configuración PostgreSQL incompleta.");
        }
        var source = new PGSimpleDataSource();
        source.setUrl(jdbcUrl);
        source.setUser(user);
        source.setPassword(password);
        Flyway.configure().dataSource(source).locations("classpath:db/migration").load().migrate();
    }
}
