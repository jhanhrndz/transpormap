package com.jhandev.transpormap.alert.persistence;

import com.jhandev.transpormap.alert.AlertTimeRules;
import com.jhandev.transpormap.alert.AlertPublished;
import com.jhandev.transpormap.alert.CreateAlertCommand;
import com.jhandev.transpormap.alert.GeoPoint;
import com.jhandev.transpormap.alert.AlertSearch;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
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
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Repository
@Transactional
@ConditionalOnProperty(name = "transpormap.api.enabled", havingValue = "true")
class JpaAlertRepository implements AlertRepository {
    private static final String VIEWER_IS_ADMIN = """
            exists (select 1 from AccountEntity viewer where viewer.id = :account and viewer.role = 'ADMIN')
            """;
    private static final String VISIBLE_FOR_ACCOUNT = "(a.removedAt is null or " + VIEWER_IS_ADMIN + ")";
    private static final String SELECT_FIELDS = """
            select a, author.alias,
                   (select count(*) from AlertConfirmationEntity v where v.alertId = a.id and v.value = 'still_active'),
                   (select count(*) from AlertConfirmationEntity v where v.alertId = a.id and v.value = 'no_longer_active'),
                   (select max(v.updatedAt) from AlertConfirmationEntity v where v.alertId = a.id),
                   mine.value, mine.updatedAt
            """;
    private static final String VISIBLE_SOURCE = """
            from AlertEntity a join AccountEntity author on author.id = a.authorId
            left join AlertConfirmationEntity mine on mine.alertId = a.id and mine.voterId = :account
            where
            """ + VISIBLE_FOR_ACCOUNT;
    private static final String SELECT_VISIBLE = SELECT_FIELDS + VISIBLE_SOURCE;
    private static final String COUNT_OWN = "select count(*) from AlertEntity owned where owned.authorId = :account"
            + " and (owned.removedAt is null or " + VIEWER_IS_ADMIN + ")";
    private static final String ORDER = " order by a.receivedAt desc, a.id desc";

    private final EntityManager entityManager;
    private final AlertRows rows;
    private final AccountRepository accounts;
    private final Clock clock;
    private final ApplicationEventPublisher events;
    private final int maxAlertsPerHour;

    JpaAlertRepository(EntityManager entityManager, AlertRows rows, AccountRepository accounts,
            ObjectProvider<Clock> clocks, ApplicationEventPublisher events,
            @Value("${transpormap.alerts.max-per-account-per-hour:5}") int maxAlertsPerHour) {
        if (maxAlertsPerHour < 1 || maxAlertsPerHour > 100) {
            throw new IllegalArgumentException("El límite debe estar entre 1 y 100");
        }
        this.entityManager = entityManager;
        this.rows = rows;
        this.accounts = accounts;
        this.clock = clocks.getIfAvailable(Clock::systemUTC);
        this.events = events;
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
        events.publishEvent(new AlertPublished());
        return new Created(alert.id, true);
    }

    @Override
    public Optional<VisibleAlert> findVisible(UUID account, UUID id) {
        requireActive(account, LockModeType.PESSIMISTIC_READ);
        return visibleForAccount(account, id);
    }

    @Override
    public Optional<VisibleAlert> close(UUID actor, UUID id) {
        var account = accounts.lockActive(actor).orElseThrow(Unavailable::new);
        var candidate = rows.findLocked(id).filter(alert -> alert.removedAt == null);
        if (candidate.isEmpty()) return Optional.empty();
        var alert = candidate.orElseThrow();
        boolean author = actor.equals(alert.authorId);
        if (!author && !"ADMIN".equals(account.role())) throw new ClosureForbidden();
        if (alert.closedAt == null) {
            Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
            if (!now.isBefore(alert.expiresAt)) throw new ClosureExpired();
            alert.close(actor, now, author ? "author_closed" : "admin_closed");
        }
        return visibleForAccount(actor, id);
    }

    @Override
    public int markExpired(Instant now) {
        return rows.markExpired(now.truncatedTo(ChronoUnit.MICROS));
    }

    @Override
    public long countConfirmedOwnAlerts(UUID account) {
        accounts.lockActive(account).orElseThrow(Unavailable::new);
        return rows.countConfirmedOwnAlerts(account);
    }

    private Optional<VisibleAlert> visibleForAccount(UUID account, UUID id) {
        return entityManager.createQuery(SELECT_VISIBLE + " and a.id = :id", Object[].class)
                .setParameter("account", account).setParameter("id", id)
                .getResultList().stream().findFirst().map(JpaAlertRepository::visible);
    }

    @Override
    public boolean attachPhoto(UUID account, UUID alertId, String key, int size, String sha256) {
        requireActive(account, LockModeType.PESSIMISTIC_READ);
        var alert = rows.findLocked(alertId).orElseThrow(Unavailable::new);
        if (!account.equals(alert.authorId) || alert.removedAt != null) throw new Unavailable();
        var photo = entityManager.find(AlertPhotoEntity.class, alertId);
        if (photo != null) {
            if (sha256.equals(photo.sha256)) return false;
            throw new Conflict();
        }
        if (!("none".equals(alert.photoIntent) || "pending".equals(alert.photoIntent)) || alert.closedAt != null) throw new Unavailable();
        entityManager.persist(new AlertPhotoEntity(alertId, key, size, sha256));
        alert.photoIntent = "available";
        return true;
    }

    @Override
    public Optional<PhotoMetadata> photo(UUID account, UUID alertId) {
        requireActive(account, LockModeType.PESSIMISTIC_READ);
        return entityManager.createQuery("""
                select photo from AlertPhotoEntity photo join AlertEntity a on a.id = photo.alertId
                where a.id = :id and (a.removedAt is null or exists (
                    select 1 from AccountEntity viewer where viewer.id = :account and viewer.role = 'ADMIN'))
                """, AlertPhotoEntity.class).setParameter("id", alertId).setParameter("account", account)
                .getResultList().stream().findFirst()
                .map(AlertPhotoEntity::metadata);
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public Optional<ModerationAlert> lockForModeration(UUID id) {
        return rows.findLocked(id).map(alert -> new ModerationAlert(alert.authorId, alert.removedAt));
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void setHiddenAt(UUID id, Instant hiddenAt) {
        rows.getReferenceById(id).setHiddenAt(hiddenAt);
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
    public MapResult listOwn(UUID account, int limit, Instant before, UUID beforeId) {
        validatePaging(limit, before, beforeId);
        requireActive(account, LockModeType.PESSIMISTIC_READ);
        // A single snapshot keeps the total and visible rows consistent during moderation.
        var query = entityManager.createQuery(SELECT_FIELDS + ", (" + COUNT_OWN + ") " + VISIBLE_SOURCE
                + " and a.authorId = :account"
                + (before == null ? "" : " and (a.receivedAt, a.id) < (:before, :beforeId)")
                + ORDER, Object[].class).setParameter("account", account).setMaxResults(limit);
        if (before != null) query.setParameter("before", before).setParameter("beforeId", beforeId);
        var records = query.getResultList();
        long total = records.isEmpty()
                ? entityManager.createQuery(COUNT_OWN, Long.class).setParameter("account", account).getSingleResult()
                : (Long) records.getFirst()[7];
        return new MapResult(records.stream().map(JpaAlertRepository::visible).toList(), total);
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

    @Override
    public MapResult map(UUID account, AlertSearch search, Instant now, int limit) {
        return map(account,search,now,limit,null,null);
    }

    @Override
    public MapResult map(UUID account, AlertSearch search, Instant now, int limit, Instant before, UUID beforeId) {
        if (search == null || search.bounds() == null || now == null || limit < 1 || limit > 500
                || (before==null)!=(beforeId==null)) {
            throw new IllegalArgumentException("Consulta de mapa inválida");
        }
        requireActive(account, LockModeType.PESSIMISTIC_READ);
        String spatial=postgisSchema();
        String where=" from transpormap_private.tm_alert a where (a.removed_at is null or exists "
                + "(select 1 from transpormap_private.tm_account viewer where viewer.id = :viewer and viewer.role = 'ADMIN')) and " + spatial
                + ".ST_Intersects(a.location," + spatial + ".ST_MakeEnvelope(:west,:south,:east,:north,4326))";
        if (search.category()!=null) where+=" and a.category=:category";
        if (search.severity()!=null) where+=" and a.severity=:severity";
        if ("active".equals(search.status())) where+=" and a.closed_at is null and a.expires_at>:now";
        if ("expired".equals(search.status())) where+=" and a.closed_at is null and a.expires_at<=:now";
        if ("closed".equals(search.status())) where+=" and a.closed_at is not null";
        if (search.center()!=null) where+=" and " + spatial + ".ST_DWithin(cast(a.location as " + spatial
                + ".geography),cast("+spatial+".ST_SetSRID("+spatial+".ST_MakePoint(:lon,:lat),4326) as "
                + spatial + ".geography),:radiusMeters)";
        if (search.corridor()!=null) where+=" and " + spatial + ".ST_DWithin(cast(a.location as " + spatial
                + ".geography),cast("+spatial+".ST_SetSRID("+spatial+".ST_MakeLine("
                + spatial+".ST_MakePoint(:startLon,:startLat),"+spatial+".ST_MakePoint(:endLon,:endLat)),4326) as "
                + spatial + ".geography),1000)";
        var countQuery=entityManager.createNativeQuery("select count(*)"+where).setParameter("viewer",account);
        bindMap(countQuery,search,now);
        long total=((Number)countQuery.getSingleResult()).longValue();
        if(total==0) return new MapResult(List.of(),0);
        String cursor=before==null ? "" : " and (a.received_at,a.id) < (:before,:beforeId)";
        var idsQuery=entityManager.createNativeQuery("select a.id"+where+cursor+" order by a.received_at desc,a.id desc",UUID.class)
                .setParameter("viewer",account);
        bindMap(idsQuery,search,now);
        if(before!=null) idsQuery.setParameter("before",before).setParameter("beforeId",beforeId);
        idsQuery.setMaxResults(limit);
        var ids=idsQuery.getResultList();
        if(ids.isEmpty()) return new MapResult(List.of(),total);
        var records=entityManager.createQuery(SELECT_VISIBLE+" and a.id in :ids"+ORDER,Object[].class)
                .setParameter("account",account).setParameter("ids",ids).getResultList().stream()
                .map(JpaAlertRepository::visible).toList();
        return new MapResult(records,total);
    }

    private static void bindMap(jakarta.persistence.Query query,AlertSearch search,Instant now) {
        var b=search.bounds();
        query.setParameter("west",b.west()).setParameter("south",b.south())
                .setParameter("east",b.east()).setParameter("north",b.north());
        if(search.category()!=null) query.setParameter("category",search.category());
        if(search.severity()!=null) query.setParameter("severity",search.severity());
        if("active".equals(search.status()) || "expired".equals(search.status())) query.setParameter("now",now);
        if(search.center()!=null) query.setParameter("lon",search.center().longitude()).setParameter("lat",search.center().latitude())
                .setParameter("radiusMeters",search.radiusMeters());
        if(search.corridor()!=null) query.setParameter("startLon",search.corridor().start().longitude())
                .setParameter("startLat",search.corridor().start().latitude())
                .setParameter("endLon",search.corridor().end().longitude()).setParameter("endLat",search.corridor().end().latitude());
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
                (String) record[5], (Instant) record[6], alert.placeReference, alert.removedAt != null, alert.closureReason);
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
