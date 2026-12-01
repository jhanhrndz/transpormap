package com.jhandev.transpormap.moderation.persistence;

import com.jhandev.transpormap.moderation.ModerationRules;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "tm_abuse_report", schema = "transpormap_private")
class AbuseReportEntity {
    @Id @GeneratedValue(strategy = GenerationType.UUID)
    UUID id;
    @Column(name = "reporter_id", nullable = false)
    UUID reporterId;
    @Column(name = "target_type", nullable = false)
    String targetType;
    @Column(name = "target_id", nullable = false)
    UUID targetId;
    @Column(nullable = false, length = 500)
    String reason;
    @Column(nullable = false)
    String status;
    @Column(name = "created_at", nullable = false)
    Instant createdAt;
    @Column(name = "resolved_at")
    Instant resolvedAt;

    protected AbuseReportEntity() {}

    AbuseReportEntity(ModerationRules.AbuseReport report, String targetType) {
        this.reporterId = report.reporterId();
        this.targetType = targetType;
        this.targetId = report.target().id();
        this.reason = report.reason();
        this.status = "open";
        this.createdAt = report.createdAt();
    }

    void resolve(Instant time, boolean dismissed) {
        status = dismissed ? "dismissed" : "actioned";
        resolvedAt = time;
    }
}
