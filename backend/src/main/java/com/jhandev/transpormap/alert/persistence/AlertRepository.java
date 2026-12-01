package com.jhandev.transpormap.alert.persistence;

import com.jhandev.transpormap.alert.CreateAlertCommand;
import com.jhandev.transpormap.alert.GeoPoint;
import com.jhandev.transpormap.alert.AlertSearch;
import java.sql.SQLException;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface AlertRepository {
    record Created(UUID id, boolean created) {}

    record PhotoMetadata(String key, int size, String sha256) {}
    record ModerationAlert(UUID authorId, Instant hiddenAt) {}
    record MapResult(List<VisibleAlert> items,long total) {}

    record VisibleAlert(UUID id, String title, String description, String category, String impact,
            String severity, GeoPoint location, Instant observedAt, String roadName, GeoPoint segmentStart,
            GeoPoint segmentEnd, String authorAlias, Instant receivedAt, Instant expiresAt, Instant closedAt,
            String photoStatus, long stillActiveCount, long noLongerActiveCount, Instant latestConfirmationAt,
            UUID authorId, String myConfirmation, Instant myConfirmationAt, String placeReference, boolean hidden,
            String closureReason) {
        public VisibleAlert(UUID id, String title, String description, String category, String impact,
                String severity, GeoPoint location, Instant observedAt, String roadName, GeoPoint segmentStart,
                GeoPoint segmentEnd, String authorAlias, Instant receivedAt, Instant expiresAt, Instant closedAt,
                String photoStatus, long stillActiveCount, long noLongerActiveCount, Instant latestConfirmationAt,
                UUID authorId, String myConfirmation, Instant myConfirmationAt) {
            this(id, title, description, category, impact, severity, location, observedAt, roadName, segmentStart,
                    segmentEnd, authorAlias, receivedAt, expiresAt, closedAt, photoStatus, stillActiveCount,
                    noLongerActiveCount, latestConfirmationAt, authorId, myConfirmation, myConfirmationAt, null, false, null);
        }
    }

    final class Conflict extends RuntimeException {}
    final class ClosureForbidden extends RuntimeException {}
    final class ClosureExpired extends RuntimeException {}
    final class Unavailable extends RuntimeException {}
    final class RateLimited extends RuntimeException {
        private final long retryAfterSeconds;

        public RateLimited(long retryAfterSeconds) {
            this.retryAfterSeconds = Math.max(1, retryAfterSeconds);
        }

        public long retryAfterSeconds() {
            return retryAfterSeconds;
        }
    }

    Created create(UUID author, String key, CreateAlertCommand command, Instant receivedAt) throws SQLException;
    Optional<VisibleAlert> findVisible(UUID account, UUID id) throws SQLException;
    Optional<VisibleAlert> close(UUID actor, UUID id);
    int markExpired(Instant now);
    long countConfirmedOwnAlerts(UUID account);
    boolean attachPhoto(UUID account, UUID alertId, String key, int size, String sha256) throws SQLException;
    Optional<PhotoMetadata> photo(UUID account, UUID alertId) throws SQLException;
    Optional<ModerationAlert> lockForModeration(UUID id);
    void setHiddenAt(UUID id, Instant hiddenAt);

    List<VisibleAlert> listVisible(UUID account, int limit) throws SQLException;

    List<VisibleAlert> listVisible(UUID account, int limit, Instant before, UUID beforeId) throws SQLException;

    List<VisibleAlert> listVisible(UUID account, int limit, Instant before, UUID beforeId, String category,
            String severity) throws SQLException;

    MapResult listOwn(UUID account, int limit, Instant before, UUID beforeId) throws SQLException;

    List<VisibleAlert> nearby(UUID account, GeoPoint center, int radiusMeters, Instant now, int limit,
            Instant before, UUID beforeId) throws SQLException;

    List<VisibleAlert> nearby(UUID account, GeoPoint center, int radiusMeters, Instant now, int limit, Instant before,
            UUID beforeId, String category, String severity) throws SQLException;

    default MapResult map(UUID account, AlertSearch search, Instant now, int limit) throws SQLException {
        return map(account,search,now,limit,null,null);
    }
    MapResult map(UUID account, AlertSearch search, Instant now, int limit, Instant before, UUID beforeId) throws SQLException;
}
