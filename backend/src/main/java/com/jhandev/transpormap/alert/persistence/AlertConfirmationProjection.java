package com.jhandev.transpormap.alert.persistence;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.Immutable;

@Entity
@Immutable
@IdClass(AlertConfirmationProjection.Key.class)
@Table(schema = "transpormap_private", name = "tm_confirmation")
class AlertConfirmationProjection {
    @Id
    @Column(name = "alert_id") UUID alertId;
    @Id
    @Column(name = "voter_id") UUID voterId;
    String value;
    @Column(name = "updated_at") Instant updatedAt;

    protected AlertConfirmationProjection() {}

    record Key(UUID alertId, UUID voterId) {}
}
