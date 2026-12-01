ALTER TABLE transpormap_private.tm_alert DROP CONSTRAINT tm_alert_photo_intent_check;
ALTER TABLE transpormap_private.tm_alert ADD CONSTRAINT tm_alert_photo_intent_check
    CHECK (photo_intent IN ('none', 'pending', 'available'));

CREATE TABLE transpormap_private.tm_alert_photo (
    alert_id uuid PRIMARY KEY REFERENCES transpormap_private.tm_alert(id) ON DELETE CASCADE,
    storage_key varchar(64) NOT NULL UNIQUE CHECK (storage_key ~ '^[0-9a-fA-F-]{36}\.jpg$'),
    content_type varchar(32) NOT NULL CHECK (content_type = 'image/jpeg'),
    byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 5242880),
    sha256 char(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    uploaded_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON transpormap_private.tm_alert_photo FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
            EXECUTE format('REVOKE ALL ON transpormap_private.tm_alert_photo FROM %I',api_role);
        END IF;
    END LOOP;
END $$;
