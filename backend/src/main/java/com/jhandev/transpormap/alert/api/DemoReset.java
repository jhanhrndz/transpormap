package com.jhandev.transpormap.alert.api;

import com.jhandev.transpormap.alert.photo.PortfolioPhotoSeeder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.SQLException;
import javax.sql.DataSource;
import org.springframework.core.io.ClassPathResource;

/** Resets an explicitly designated synthetic database without deleting alert idempotency keys. */
final class DemoReset {
    private static final String ACTOR = "11000000-0000-4000-8000-000000000002";
    private final DataSource source;
    private final boolean enabled;
    private final String database;
    private final String marker;

    DemoReset(DataSource source, boolean enabled, String database, String marker) {
        this.source = source;
        this.enabled = enabled;
        this.database = database;
        this.marker = marker;
    }

    void reset() throws Exception {
        if (!enabled) return;
        if (database == null || !database.matches("transpormap_demo_[a-z0-9_]{1,40}")
                || marker == null || marker.length() < 16 || marker.length() > 128) {
            throw new IllegalStateException("El reinicio requiere una base de demo dedicada y su marcador.");
        }
        try (Connection connection = source.getConnection()) {
            connection.setAutoCommit(false);
            try {
                validateGuard(connection);
                try (var statement = connection.createStatement()) {
                    statement.execute("select pg_advisory_xact_lock(735942101)");
                    statement.execute("lock table transpormap_private.tm_account, transpormap_private.tm_alert in share row exclusive mode");
                    // Record automated state changes as moderation decisions; the append-only audit remains intact.
                    statement.execute("""
                        insert into transpormap_private.tm_moderation_decision(id, moderator_id, target_type, target_id, action, reason, created_at)
                        select gen_random_uuid(), '%s'::uuid, 'account', id, 'reactivate', 'Reinicio de datos sintéticos de demostración', now()
                        from transpormap_private.tm_account
                        where id::text like '11000000-0000-4000-8000-00000000000_'
                          and issuer='urn:transpormap:local' and subject=id::text and role='USER' and state='SUSPENDED'
                        """.formatted(ACTOR));
                    statement.execute("""
                        update transpormap_private.tm_refresh_session set revoked_at=now()
                        where revoked_at is null and account_id in (
                          select id from transpormap_private.tm_account
                          where id::text like '11000000-0000-4000-8000-00000000000_'
                            and issuer='urn:transpormap:local' and subject=id::text and role='USER' and state='SUSPENDED')
                        """);
                    statement.execute("""
                        update transpormap_private.tm_account set state='ACTIVE', version=version+1
                        where id::text like '11000000-0000-4000-8000-00000000000_'
                          and issuer='urn:transpormap:local' and subject=id::text and role='USER' and state='SUSPENDED'
                        """);
                    statement.execute("""
                        insert into transpormap_private.tm_moderation_decision(id, moderator_id, target_type, target_id, action, reason, created_at)
                        select gen_random_uuid(), '%s'::uuid, 'alert', id,
                          case when id::text like '22000000-0000-4000-8000-0000000000__' and client_report_id=id and idempotency_key=id::text then 'restore' else 'hide' end,
                          'Reinicio de datos sintéticos de demostración', now()
                        from transpormap_private.tm_alert
                        where (id::text like '22000000-0000-4000-8000-0000000000__' and client_report_id=id and idempotency_key=id::text and removed_at is not null)
                           or (not (id::text like '22000000-0000-4000-8000-0000000000__' and client_report_id=id and idempotency_key=id::text) and removed_at is null)
                        """.formatted(ACTOR));
                    statement.execute("""
                        update transpormap_private.tm_alert set removed_at=now()
                        where removed_at is null and not (id::text like '22000000-0000-4000-8000-0000000000__'
                          and client_report_id=id and idempotency_key=id::text)
                        """);
                    statement.execute("""
                        update transpormap_private.tm_alert set removed_at=null, closed_at=null, closed_by=null,
                          closure_reason=null, expired_at=null
                        where id::text like '22000000-0000-4000-8000-0000000000__'
                          and client_report_id=id and idempotency_key=id::text
                        """);
                    statement.execute(new ClassPathResource("db/seed/portfolio.sql").getContentAsString(StandardCharsets.UTF_8));
                }
                PortfolioPhotoSeeder.attach(connection, Path.of("var/photos"));
                connection.commit();
            } catch (Exception error) {
                connection.rollback();
                throw error;
            }
        }
    }

    private void validateGuard(Connection connection) throws SQLException {
        try (var check = connection.prepareStatement("select current_database() = ? and exists (select 1 from transpormap_private.tm_demo_reset_guard where marker = ?)")) {
            check.setString(1, database);
            check.setString(2, marker);
            try (var result = check.executeQuery()) {
                if (!result.next() || !result.getBoolean(1)) throw new IllegalStateException("La base de demo no está autorizada para reinicio.");
            }
        }
    }
}
