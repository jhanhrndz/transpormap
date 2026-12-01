ALTER TABLE transpormap_private.tm_alert
    ADD COLUMN expired_at timestamptz,
    ADD COLUMN closure_reason text,
    ADD COLUMN closed_by uuid REFERENCES transpormap_private.tm_account (id) ON DELETE SET NULL,
    ADD CONSTRAINT tm_alert_expiration_matches_deadline CHECK (
        expired_at IS NULL OR (expired_at = expires_at AND closed_at IS NULL)
    ),
    ADD CONSTRAINT tm_alert_closure_reason_valid CHECK (
        closure_reason IS NULL OR (closure_reason IN ('author_closed', 'admin_closed') AND closed_at IS NOT NULL)
    );

CREATE INDEX tm_alert_expiration_due_idx ON transpormap_private.tm_alert (expires_at)
    WHERE expired_at IS NULL AND closed_at IS NULL AND removed_at IS NULL;
