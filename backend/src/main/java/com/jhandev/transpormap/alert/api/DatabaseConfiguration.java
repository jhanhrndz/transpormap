package com.jhandev.transpormap.alert.api;

import com.jhandev.transpormap.alert.photo.PortfolioPhotoSeeder;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.sql.SQLException;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.postgresql.ds.PGSimpleDataSource;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnExpression;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.ClassPathResource;

@Configuration
@ConditionalOnExpression("${transpormap.api.enabled:false} or ${transpormap.seed.enabled:false} or ${transpormap.auth.local.enabled:false}")
class DatabaseConfiguration {
    @Bean
    DataSource alertDataSource(@Value("${transpormap.db.url}") String url,
                               @Value("${transpormap.db.user}") String user,
                               @Value("${transpormap.db.password}") String password,
                               @Value("${transpormap.db.compose.network:false}") boolean composeNetwork,
                               @Value("${transpormap.seed.enabled:false}") boolean seed,
                               @Value("${transpormap.photos.directory:var/photos}") String photoDirectory)
            throws SQLException, IOException {
        PostgresUrlPolicy.validate(url, composeNetwork);
        if (user.isBlank() || password.isBlank()) {
            throw new IllegalArgumentException("Configuración de base de datos inválida");
        }
        var source = new PGSimpleDataSource();
        source.setUrl(url);
        if (url.contains("sslmode=verify-full") && !url.contains("sslrootcert=")) {
            source.setSslfactory("org.postgresql.ssl.DefaultJavaSSLFactory");
        }
        source.setUser(user);
        source.setPassword(password);
        Flyway.configure().dataSource(source).locations("classpath:db/migration").load().migrate();
        if (seed) {
            var sql = new ClassPathResource("db/seed/portfolio.sql").getContentAsString(StandardCharsets.UTF_8);
            try (var connection = source.getConnection(); var statement = connection.createStatement()) {
                connection.setAutoCommit(false);
                statement.execute(sql);
                PortfolioPhotoSeeder.attach(connection, Path.of(photoDirectory));
                connection.commit();
            }
        }
        return source;
    }
}
