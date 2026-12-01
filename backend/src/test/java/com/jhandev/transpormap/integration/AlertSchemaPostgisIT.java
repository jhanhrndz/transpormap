package com.jhandev.transpormap.integration;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.charset.StandardCharsets;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@Testcontainers
class AlertSchemaPostgisIT {
    private static final DockerImageName IMAGE = DockerImageName.parse(
            "postgis/postgis@sha256:b2379049e1d7623127ec61ba802a44706109bf91c23ec76b8f323888fd037ed9")
            .asCompatibleSubstituteFor("postgres");
    @Container
    private static final PostgreSQLContainer DATABASE = new PostgreSQLContainer(IMAGE);

    @Test
    void schemaEnforcesIdentityAndIdempotencyAndPreservesColombianPoint() throws Exception {
        try (var connection = DriverManager.getConnection(DATABASE.getJdbcUrl(), DATABASE.getUsername(), DATABASE.getPassword());
             var resource = getClass().getResourceAsStream("/db/migration/V1__h1_foundation.sql")) {
            assertNotNull(resource, "Migration must be packaged");
            try (var statement = connection.createStatement()) {
                statement.execute("CREATE ROLE anon; CREATE ROLE authenticated");
                statement.execute(new String(resource.readAllBytes(), StandardCharsets.UTF_8));
            }
            try (var statement=connection.createStatement(); var grants=statement.executeQuery("""
                    SELECT NOT EXISTS (
                      SELECT 1 FROM pg_namespace n, LATERAL aclexplode(coalesce(n.nspacl, acldefault('n',n.nspowner))) a
                      WHERE n.nspname='transpormap_private' AND a.grantee=0 AND a.privilege_type='USAGE'
                    ) AND coalesce((SELECT bool_and(NOT has_schema_privilege(r.oid,'transpormap_private','USAGE')
                        AND NOT has_table_privilege(r.oid,'transpormap_private.tm_alert','SELECT'))
                      FROM pg_roles r WHERE r.rolname IN ('anon','authenticated')),true)
                    """)) {
                assertTrue(grants.next());
                assertTrue(grants.getBoolean(1),"Los roles públicos no deben poder consultar el esquema privado");
            }
            UUID author = UUID.randomUUID();
            UUID report = UUID.randomUUID();
            String spatialSchema;
            try (var q=connection.createStatement(); var r=q.executeQuery("SELECT quote_ident(n.nspname) FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='postgis'")) {
                assertTrue(r.next()); spatialSchema=r.getString(1);
            }
            try (var account = connection.prepareStatement("INSERT INTO transpormap_private.tm_account(id, issuer, subject, alias, state, role) VALUES (?, ?, ?, ?, ?, ?)")) {
                account.setObject(1, author);
                account.setString(2, "https://identity.example.test");
                account.setString(3, "synthetic-subject");
                account.setString(4, "Demo");
                account.setString(5, "ACTIVE");
                account.setString(6, "USER");
                assertEquals(1, account.executeUpdate());
                account.setObject(1, UUID.randomUUID());
                assertThrows(SQLException.class, account::executeUpdate);
            }
            String insert = """
                INSERT INTO transpormap_private.tm_alert(id, author_id, client_report_id, idempotency_key, request_hash,
                    title, description, category, impact, severity, location, observed_at, received_at, expires_at, photo_intent)
                VALUES (?, ?, ?, ?, ?, 'Alerta demo', 'Descripción sintética', 'accident', 'closed', 'unknown',
                    %1$s.ST_SetSRID(%1$s.ST_MakePoint(-74.8, 10.99), 4326), '2026-01-01T10:00:00Z',
                    '2026-01-01T10:01:00Z', '2026-01-02T10:00:00Z', 'none')
                """.formatted(spatialSchema);
            try (var alert = connection.prepareStatement(insert)) {
                alert.setObject(1, UUID.randomUUID());
                alert.setObject(2, author);
                alert.setObject(3, report);
                alert.setString(4, "synthetic-key-123456");
                alert.setString(5, "a".repeat(64));
                assertEquals(1, alert.executeUpdate());
                alert.setObject(1, UUID.randomUUID());
                assertThrows(SQLException.class, alert::executeUpdate);
            }
            try (var query = connection.createStatement();
                 var result = query.executeQuery(("SELECT %1$s.ST_X(location), %1$s.ST_Y(location), %1$s.ST_SRID(location) FROM transpormap_private.tm_alert").formatted(spatialSchema))) {
                assertTrue(result.next());
                assertEquals(-74.8, result.getDouble(1), 0.0000001);
                assertEquals(10.99, result.getDouble(2), 0.0000001);
                assertEquals(4326, result.getInt(3));
                assertFalse(result.next());
            }
        }
    }
}
