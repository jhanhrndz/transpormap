package com.jhandev.transpormap.alert.persistence;

import com.jhandev.transpormap.alert.ConfirmationRules;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@IdClass(AlertConfirmationEntity.Key.class)
@Table(schema = "transpormap_private", name = "tm_confirmation")
class AlertConfirmationEntity {
    @Id
    @Column(name = "alert_id") UUID alertId;
    @Id
    @Column(name = "voter_id") UUID voterId;
    String value;
    @Column(name = "updated_at") Instant updatedAt;

    protected AlertConfirmationEntity() {}

    AlertConfirmationEntity(UUID alertId, UUID voterId, ConfirmationRules.Confirmation confirmation) {
        this.alertId = alertId;
        this.voterId = voterId;
        update(confirmation);
    }

    void update(ConfirmationRules.Confirmation confirmation) {
        this.value = switch (confirmation.choice()) {
            case STILL_ACTIVE -> "still_active";
            case NO_LONGER_ACTIVE -> "no_longer_active";
        };
        this.updatedAt = confirmation.confirmedAt();
    }

    ConfirmationRules.Confirmation view() {
        var choice = switch (value) {
            case "still_active" -> ConfirmationRules.Choice.STILL_ACTIVE;
            case "no_longer_active" -> ConfirmationRules.Choice.NO_LONGER_ACTIVE;
            default -> throw new IllegalStateException("Confirmación almacenada no válida");
        };
        return new ConfirmationRules.Confirmation(choice, updatedAt);
    }

    record Key(UUID alertId, UUID voterId) {}
}
