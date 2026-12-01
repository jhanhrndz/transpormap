CREATE TABLE transpormap_private.tm_abuse_report (
    id uuid PRIMARY KEY,
    reporter_id uuid NOT NULL REFERENCES transpormap_private.tm_account (id),
    target_type text NOT NULL CHECK (target_type IN ('alert', 'account')),
    target_id uuid NOT NULL,
    reason varchar(500) NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500),
    status text NOT NULL CHECK (status IN ('open', 'actioned')),
    created_at timestamptz NOT NULL,
    CONSTRAINT tm_abuse_report_reporter_target_unique UNIQUE (reporter_id, target_type, target_id)
);

CREATE INDEX tm_abuse_report_queue_idx
    ON transpormap_private.tm_abuse_report (created_at, id) WHERE status = 'open';

CREATE INDEX tm_abuse_report_rate_idx
    ON transpormap_private.tm_abuse_report (reporter_id, created_at DESC);

CREATE TABLE transpormap_private.tm_moderation_decision (
    id uuid PRIMARY KEY,
    report_id uuid REFERENCES transpormap_private.tm_abuse_report (id) ON DELETE SET NULL,
    moderator_id uuid NOT NULL REFERENCES transpormap_private.tm_account (id),
    target_type text NOT NULL CHECK (target_type IN ('alert', 'account')),
    target_id uuid NOT NULL,
    action text NOT NULL CHECK (action IN ('hide', 'restore', 'suspend', 'reactivate')),
    reason varchar(500) NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500),
    created_at timestamptz NOT NULL,
    CONSTRAINT tm_moderation_decision_one_per_report UNIQUE (report_id),
    CONSTRAINT tm_moderation_decision_target_action_check CHECK (
        (target_type = 'alert' AND action IN ('hide', 'restore')) OR
        (target_type = 'account' AND action IN ('suspend', 'reactivate'))
    )
);

CREATE INDEX tm_moderation_decision_history_idx
    ON transpormap_private.tm_moderation_decision (target_type, target_id, created_at DESC);

REVOKE ALL ON transpormap_private.tm_abuse_report FROM PUBLIC;
REVOKE ALL ON transpormap_private.tm_moderation_decision FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
            EXECUTE format('REVOKE ALL ON transpormap_private.tm_abuse_report FROM %I', api_role);
            EXECUTE format('REVOKE ALL ON transpormap_private.tm_moderation_decision FROM %I', api_role);
        END IF;
    END LOOP;
END $$;
