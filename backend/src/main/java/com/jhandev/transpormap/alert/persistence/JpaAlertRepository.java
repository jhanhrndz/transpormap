package com.jhandev.transpormap.alert.persistence;

import com.jhandev.transpormap.alert.AlertTimeRules;
import com.jhandev.transpormap.alert.CreateAlertCommand;
import com.jhandev.transpormap.alert.GeoPoint;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
@Transactional
@ConditionalOnProperty(name = "transpormap.api.enabled", havingValue = "true")
class JpaAlertRepository implements AlertRepository {
    private static final String SELECT_VISIBLE = """
            select a, author.alias,
                   (select count(*) from AlertConfirmationProjection v where v.alertId = a.id and v.value = 'still_active'),
                   (select count(*) from AlertConfirmationProjection v where v.alertId = a.id and v.value = 'no_longer_active'),
                   (select max(v.updatedAt) from AlertConfirmationProjection v where v.alertId = a.id),
                   mine.value, mine.updatedAt
            from AlertEntity a join AccountEntity author on author.id = a.authorId
            left join AlertConfirmationProjection mine on mine.alertId = a.id and mine.voterId = :account
            where a.removedAt is null
            """;
    private static final String ORDER = " order by a.receivedAt desc, a.id desc";

    private final EntityManager entityManager;
    private final AlertRows rows;
    private final int maxAlertsPerHour;

    JpaAlertRepository(EntityManager entityManager, AlertRows rows,
            @Value("${transpormap.alerts.max-per-account-per-hour:5}") int maxAlertsPerHour) {
        if (maxAlertsPerHour < 1 || maxAlertsPerHour > 100) {
            throw new IllegalArgumentException("El límite debe estar entre 1 y 100");
        }
        this.entityManager = entityManager;
        this.rows = rows;
        this.maxAlertsPerHour = maxAlertsPerHour;
    }

    @Override
    public Created create(UUID author, String key, CreateAlertCommand command, Instant receivedAt) {
        if (key == null || key.length() < 16 || key.length() > 128) {
            throw new IllegalArgumentException("Clave inválida");
        }
        AlertTimeRules.validateObservedAt(command.observedAt(), Clock.fixed(receivedAt, ZoneOffset.UTC));
        String fingerprint = hash(command);
        requireActive(author, LockModeType.PESSIMISTIC_WRITE);
        var matches = rows.findByAuthorIdAndClientReportIdOrAuthorIdAndIdempotencyKey(
                author, command.clientReportId(), author, key);
        if (!matches.isEmpty()) {
            var existing = matches.getFirst();
            if (matches.size() != 1 || !command.clientReportId().equals(existing.clientReportId)
                    || !key.equals(existing.idempotencyKey) || !fingerprint.equals(existing.requestHash)) {
                throw new Conflict();
            }
            if (existing.removedAt != null) throw new Unavailable();
            return new Created(existing.id, false);
        }
        long retryAfter = publicationRetryAfter(author, receivedAt);
        if (retryAfter > 0) throw new RateLimited(retryAfter);

        var alert = new AlertEntity(author, key, fingerprint, command, receivedAt);
        prepareGeometryWrites();
        entityManager.persist(alert);
        return new Created(alert.id, true);
    }

    @Override
    public Optional<VisibleAlert> findVisible(UUID account, UUID id) {
        requireActive(account, LockModeType.PESSIMISTIC_READ);
        return entityManager.createQuery(SELECT_VISIBLE + " and a.id = :id", Object[].class)
                .setParameter("account", account).setParameter("id", id)
                .getResultList().stream().findFirst().map(JpaAlertRepository::visible);
    }

    @Override
    public boolean attachPhoto(UUID account, UUID alertId, String key, int size, String sha256) {
        requireActive(account, LockModeType.PESSIMISTIC_READ);
        var alert = rows.findForPhoto(alertId).orElseThrow(Unavailable::new);
        if (!account.equals(alert.authorId) || alert.removedAt != null) throw new Unavailable();
        var photo = entityManager.find(AlertPhotoEntity.class, alertId);
        if (photo != null) {
            if (sha256.equals(photo.sha256)) return false;
            throw new Conflict();
        }
        if (!"pending".equals(alert.photoIntent) || alert.closedAt != null) throw new Unavailable();
        entityManager.persist(new AlertPhotoEntity(alertId, key, size, sha256));
        alert.photoIntent = "available";
        return true;
    }

    @Override
    public Optional<PhotoMetadata> photo(UUID account, UUID alertId) {
        requireActive(account, LockModeType.PESSIMISTIC_READ);
        return entityManager.createQuery("""
                select photo from AlertPhotoEntity photo join AlertEntity a on a.id = photo.alertId
                where a.id = :id and a.removedAt is null
                """, AlertPhotoEntity.class).setParameter("id", alertId).getResultList().stream().findFirst()
                .map(AlertPhotoEntity::metadata);
    }

    @Override
    public List<VisibleAlert> listVisible(UUID account, int limit) {
        return listVisible(account, limit, null, null, null, null);
    }

    @Override
    public List<VisibleAlert> listVisible(UUID account, int limit, Instant before, UUID beforeId) {
        return listVisible(account, limit, before, beforeId, null, null);
    }

    @Override
    public List<VisibleAlert> listVisible(UUID account, int limit, Instant before, UUID beforeId, String category,
            String severity) {
        validatePaging(limit, before, beforeId);
        requireActive(account, LockModeType.PESSIMISTIC_READ);
        var query = entityManager.createQuery(SELECT_VISIBLE
                + (category == null ? "" : " and a.category = :category")
                + (severity == null ? "" : " and a.severity = :severity")
                + (before == null ? "" : " and (a.receivedAt, a.id) < (:before, :beforeId)")
                + ORDER, Object[].class).setParameter("account", account).setMaxResults(limit);
        if (category != null) query.setParameter("category", category);
        if (severity != null) query.setParameter("severity", severity);
        if (before != null) query.setParameter("before", before).setParameter("beforeId", beforeId);
        return query.getResultList().stream().map(JpaAlertRepository::visible).toList();
    }

    @Override
    public List<VisibleAlert> nearby(UUID account, GeoPoint center, int radiusMeters, Instant now, int limit,
            Instant before, UUID beforeId) {
        return nearby(account, center, radiusMeters, now, limit, before, beforeId, null, null);
    }

    @Override
    public List<VisibleAlert> nearby(UUID account, GeoPoint center, int radiusMeters, Instant now, int limit,
            Instant before, UUID beforeId, String category, String severity) {
        validatePaging(limit, before, beforeId);
        if (center == null || now == null || radiusMeters < 1 || radiusMeters > 100000) {
            throw new IllegalArgumentException("Consulta cercana inválida");
        }
        requireActive(account, LockModeType.PESSIMISTIC_READ);
        String spatial = postgisSchema();
        // Geography in metres and the cast used by the GiST index depend on the PostGIS schema.
        var sql = """
                select a.id from transpormap_private.tm_alert a
                where a.removed_at is null and a.closed_at is null and a.expires_at > :now
                  and %1$s.ST_DWithin(cast(a.location as %1$s.geography),
                    cast(%1$s.ST_SetSRID(%1$s.ST_MakePoint(:lon, :lat),4326) as %1$s.geography), :radius)
                """.formatted(spatial)
                + (category == null ? "" : " and a.category = :category")
                + (severity == null ? "" : " and a.severity = :severity")
                + (before == null ? "" : " and (a.received_at, a.id) < (:before, :beforeId)")
                + " order by a.received_at desc, a.id desc";
        var spatialQuery = entityManager.createNativeQuery(sql, UUID.class)
                .setParameter("now", now).setParameter("lon", center.longitude())
                .setParameter("lat", center.latitude()).setParameter("radius", radiusMeters).setMaxResults(limit);
        if (category != null) spatialQuery.setParameter("category", category);
        if (severity != null) spatialQuery.setParameter("severity", severity);
        if (before != null) spatialQuery.setParameter("before", before).setParameter("beforeId", beforeId);
        var ids = spatialQuery.getResultList();
        if (ids.isEmpty()) return List.of();
        return entityManager.createQuery(SELECT_VISIBLE + """
                 and a.id in :ids and a.closedAt is null and a.expiresAt > :now
                """ + ORDER, Object[].class)
                .setParameter("account", account).setParameter("ids", ids).setParameter("now", now)
                .getResultList().stream().map(JpaAlertRepository::visible).toList();
    }

    private void requireActive(UUID account, LockModeType lock) {
        if (entityManager.createQuery("from AccountEntity where id = :id and state = 'ACTIVE'", Object.class)
                .setParameter("id", account).setLockMode(lock).getResultList().isEmpty()) {
            throw new Unavailable();
        }
    }

    private long publicationRetryAfter(UUID author, Instant now) {
        var window = rows.publicationWindow(author, now.minusSeconds(3600));
        if (window.get(0, Long.class) < maxAlertsPerHour) return 0;
        var wait = Duration.between(now, window.get(1, Instant.class).plusSeconds(3600));
        return Math.max(1, wait.toSeconds() + (wait.getNano() == 0 ? 0 : 1));
    }

    private static void validatePaging(int limit, Instant before, UUID beforeId) {
        if (limit < 1 || limit > 101) throw new IllegalArgumentException("Límite inválido");
        if ((before == null) != (beforeId == null)) throw new IllegalArgumentException("Cursor inválido");
    }

    private String postgisSchema() {
        return (String) entityManager.createNativeQuery("""
                select pg_catalog.quote_ident(n.nspname) from pg_catalog.pg_extension e
                join pg_catalog.pg_namespace n on n.oid = e.extnamespace where e.extname = 'postgis'
                """).getSingleResult();
    }

    private void prepareGeometryWrites() {
        // The PostgreSQL JDBC driver resolves the bound geometry type on the transaction search path.
        entityManager.createNativeQuery("select pg_catalog.set_config('search_path', :path, true)")
                .setParameter("path", "pg_catalog," + postgisSchema() + ",public").getSingleResult();
    }

    private static VisibleAlert visible(Object[] record) {
        var alert = (AlertEntity) record[0];
        return new VisibleAlert(alert.id, alert.title, alert.description, alert.category, alert.impact,
                alert.severity, AlertEntity.coordinates(alert.location), alert.observedAt, alert.roadName,
                AlertEntity.coordinates(alert.segmentStart), AlertEntity.coordinates(alert.segmentEnd),
                (String) record[1], alert.receivedAt, alert.expiresAt, alert.closedAt, alert.photoIntent,
                (long) record[2], (long) record[3], (Instant) record[4], alert.authorId,
                (String) record[5], (Instant) record[6], alert.placeReference);
    }

    private static String hash(CreateAlertCommand c) {
        try {
            var bytes=new ByteArrayOutputStream(); var out=new DataOutputStream(bytes);
            text(out,c.clientReportId().toString()); text(out,c.title()); text(out,c.description());
            text(out,c.category().name()); text(out,c.impact().name()); text(out,c.severity().name());
            point(out,c.location()); out.writeLong(c.observedAt().getEpochSecond()); out.writeInt(c.observedAt().getNano());
            text(out,c.photoIntent().name()); text(out,c.roadName()); point(out,c.segmentStart()); point(out,c.segmentEnd());
            // Preserve the fingerprint of submissions created before the optional field existed.
            if (c.placeReference() != null) text(out, c.placeReference());
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes.toByteArray()));
        } catch (IOException | NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
    private static void text(DataOutputStream out,String value) throws IOException {
        if (value == null) { out.writeInt(-1); return; } byte[] b=value.getBytes(StandardCharsets.UTF_8); out.writeInt(b.length); out.write(b);
    }
    private static void point(DataOutputStream out,GeoPoint p) throws IOException {
        out.writeBoolean(p != null); if (p != null) { out.writeDouble(p.latitude()); out.writeDouble(p.longitude()); }
    }
}
