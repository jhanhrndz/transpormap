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
@Table(name = "tm_moderation_decision", schema = "transpormap_private")
class ModerationDecisionEntity {
    @Id @GeneratedValue(strategy = GenerationType.UUID)
    UUID id;
    @Column(name = "report_id")
    UUID reportId;
    @Column(name = "moderator_id", nullable = false)
    UUID moderatorId;
    @Column(name = "target_type", nullable = false)
    String targetType;
    @Column(name = "target_id", nullable = false)
    UUID targetId;
    @Column(nullable = false)
    String action;
    @Column(nullable = false, length = 500)
    String reason;
    @Column(name = "created_at", nullable = false)
    Instant createdAt;
    @Column(name = "audit_order", nullable = false, insertable = false, updatable = false)
    long auditOrder;
    @Column(name = "reverses_decision_id", updatable = false)
    UUID reversesDecisionId;

    protected ModerationDecisionEntity() {}

    ModerationDecisionEntity(UUID reportId, ModerationRules.Decision decision, String targetType, String action) {
        this(reportId, decision, targetType, action, null);
    }

    ModerationDecisionEntity(UUID reportId, ModerationRules.Decision decision, String targetType, String action,
            UUID reversesDecisionId) {
        this.reportId = reportId;
        this.moderatorId = decision.moderatorId();
        this.targetType = targetType;
        this.targetId = decision.target().id();
        this.action = action;
        this.reason = decision.reason();
        this.createdAt = decision.createdAt();
        this.reversesDecisionId = reversesDecisionId;
    }
}
