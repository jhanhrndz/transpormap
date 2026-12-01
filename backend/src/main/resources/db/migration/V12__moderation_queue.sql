ALTER TABLE transpormap_private.tm_abuse_report
    DROP CONSTRAINT tm_abuse_report_status_check,
    DROP CONSTRAINT tm_abuse_report_resolution_check,
    ADD CONSTRAINT tm_abuse_report_status_check CHECK (status IN ('open', 'actioned', 'dismissed')),
    ADD CONSTRAINT tm_abuse_report_resolution_check CHECK (
        (status = 'open' AND resolved_at IS NULL) OR
        (status IN ('actioned', 'dismissed') AND resolved_at IS NOT NULL)
    );

ALTER TABLE transpormap_private.tm_moderation_decision
    DROP CONSTRAINT tm_moderation_decision_action_check,
    DROP CONSTRAINT tm_moderation_decision_target_action_check,
    ADD CONSTRAINT tm_moderation_decision_action_check CHECK (action IN ('hide', 'restore', 'suspend', 'reactivate', 'dismiss')),
    ADD CONSTRAINT tm_moderation_decision_target_action_check CHECK (
        (target_type = 'alert' AND action IN ('hide', 'restore')) OR
        (target_type = 'account' AND action IN ('suspend', 'reactivate')) OR
        (action = 'dismiss' AND report_id IS NOT NULL)
    );

CREATE INDEX tm_abuse_report_queue_resolved_idx
    ON transpormap_private.tm_abuse_report (created_at, id) WHERE status IN ('actioned', 'dismissed');
