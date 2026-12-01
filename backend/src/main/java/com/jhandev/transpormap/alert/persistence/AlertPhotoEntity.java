package com.jhandev.transpormap.alert.persistence;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(schema = "transpormap_private", name = "tm_alert_photo")
class AlertPhotoEntity {
    @Id
    @Column(name = "alert_id") UUID alertId;
    @Column(name = "storage_key", length = 64) String storageKey;
    @Column(name = "content_type", length = 32) String contentType;
    @Column(name = "byte_size") int byteSize;
    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(length = 64) String sha256;

    protected AlertPhotoEntity() {}

    AlertPhotoEntity(UUID alertId, String key, int size, String hash) {
        this.alertId = alertId;
        this.storageKey = key;
        this.contentType = "image/jpeg";
        this.byteSize = size;
        this.sha256 = hash;
    }

    AlertRepository.PhotoMetadata metadata() {
        return new AlertRepository.PhotoMetadata(storageKey, byteSize, sha256);
    }
}
