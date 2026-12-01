package com.jhandev.transpormap.alert.persistence;

import com.jhandev.transpormap.alert.AlertTimeRules;
import com.jhandev.transpormap.alert.CreateAlertCommand;
import com.jhandev.transpormap.alert.GeoPoint;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.Locale;
import java.util.UUID;
import org.hibernate.annotations.DynamicUpdate;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.Point;
import org.locationtech.jts.geom.PrecisionModel;

@Entity
@Table(schema = "transpormap_private", name = "tm_alert")
@DynamicUpdate
class AlertEntity {
    private static final GeometryFactory GEOMETRY = new GeometryFactory(new PrecisionModel(), 4326);

    @Id UUID id;
    @Column(name = "author_id") UUID authorId;
    @Column(name = "client_report_id") UUID clientReportId;
    @Column(name = "idempotency_key", length = 128) String idempotencyKey;
    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(name = "request_hash", length = 64) String requestHash;
    String title;
    String description;
    String category;
    String impact;
    String severity;
    @Column(columnDefinition = "geometry(Point,4326)") Point location;
    @Column(name = "observed_at") Instant observedAt;
    @Column(name = "received_at") Instant receivedAt;
    @Column(name = "expires_at") Instant expiresAt;
    @Column(name = "photo_intent") String photoIntent;
    @Column(name = "road_name") String roadName;
    @Column(name = "place_reference", length = 120) String placeReference;
    @Column(name = "segment_start", columnDefinition = "geometry(Point,4326)") Point segmentStart;
    @Column(name = "segment_end", columnDefinition = "geometry(Point,4326)") Point segmentEnd;
    @Column(name = "closed_at") Instant closedAt;
    @Column(name = "closed_by") UUID closedBy;
    @Column(name = "closure_reason") String closureReason;
    @Column(name = "expired_at") Instant expiredAt;
    @Column(name = "removed_at") Instant removedAt;

    protected AlertEntity() {}

    AlertEntity(UUID author, String key, String hash, CreateAlertCommand command, Instant receivedAt) {
        this.id = UUID.randomUUID();
        this.authorId = author;
        this.clientReportId = command.clientReportId();
        this.idempotencyKey = key;
        this.requestHash = hash;
        this.title = command.title();
        this.description = command.description();
        this.category = command.category().name().toLowerCase(Locale.ROOT);
        this.impact = command.impact().name().toLowerCase(Locale.ROOT);
        this.severity = command.severity().name().toLowerCase(Locale.ROOT);
        this.location = geometry(command.location());
        this.observedAt = command.observedAt();
        this.receivedAt = receivedAt;
        this.expiresAt = AlertTimeRules.expiresAt(command.category(), command.observedAt());
        this.photoIntent = command.photoIntent().name().toLowerCase(Locale.ROOT);
        this.roadName = command.roadName();
        this.placeReference = command.placeReference();
        this.segmentStart = geometry(command.segmentStart());
        this.segmentEnd = geometry(command.segmentEnd());
    }

    void setHiddenAt(Instant hiddenAt) {
        removedAt = hiddenAt;
    }

    void close(UUID actor, Instant now, String reason) {
        closedAt = now;
        closedBy = actor;
        closureReason = reason;
    }

    private static Point geometry(GeoPoint point) {
        return point == null ? null : GEOMETRY.createPoint(new Coordinate(point.longitude(), point.latitude()));
    }

    static GeoPoint coordinates(Point point) {
        return point == null ? null : new GeoPoint(point.getY(), point.getX());
    }
}
