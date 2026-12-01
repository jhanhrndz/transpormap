CREATE TABLE transpormap_private.tm_confirmation (
    alert_id uuid NOT NULL REFERENCES transpormap_private.tm_alert (id) ON DELETE CASCADE,
    voter_id uuid NOT NULL REFERENCES transpormap_private.tm_account (id),
    value text NOT NULL CHECK (value IN ('still_active', 'no_longer_active')),
    updated_at timestamptz NOT NULL,
    PRIMARY KEY (alert_id, voter_id)
);

REVOKE ALL ON transpormap_private.tm_confirmation FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
            EXECUTE format('REVOKE ALL ON transpormap_private.tm_confirmation FROM %I', api_role);
        END IF;
    END LOOP;
END $$;
