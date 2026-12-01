package com.jhandev.transpormap.identity.session;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(schema = "transpormap_private", name = "tm_refresh_session")
class RefreshSession {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;
    @Column(name = "account_id", nullable = false)
    private UUID accountId;
    @Column(name = "absolute_expires_at", nullable = false)
    private Instant absoluteExpiresAt;
    @Column(name = "revoked_at")
    private Instant revokedAt;

    protected RefreshSession() {}

    RefreshSession(UUID accountId, Instant now) {
        this.accountId = accountId;
        this.absoluteExpiresAt = now.plus(Duration.ofDays(7));
    }

    UUID accountId() {
        return accountId;
    }

    Instant absoluteExpiresAt() {
        return absoluteExpiresAt;
    }

    boolean isActive(Instant now) {
        return revokedAt == null && now.isBefore(absoluteExpiresAt);
    }

    void revoke(Instant now) {
        if (revokedAt == null) revokedAt = now;
    }
}
