ALTER TABLE transpormap_private.tm_abuse_report
    ADD COLUMN resolved_at timestamptz;

UPDATE transpormap_private.tm_abuse_report r
SET resolved_at = COALESCE(
    (SELECT max(d.created_at) FROM transpormap_private.tm_moderation_decision d WHERE d.report_id = r.id),
    r.created_at
)
WHERE r.status = 'actioned';

ALTER TABLE transpormap_private.tm_abuse_report
    ADD CONSTRAINT tm_abuse_report_resolution_check CHECK (
        (status = 'open' AND resolved_at IS NULL) OR
        (status = 'actioned' AND resolved_at IS NOT NULL)
    );

CREATE INDEX tm_abuse_report_retention_idx
    ON transpormap_private.tm_abuse_report (resolved_at) WHERE status = 'actioned';

CREATE INDEX tm_moderation_decision_retention_idx
    ON transpormap_private.tm_moderation_decision (created_at);
