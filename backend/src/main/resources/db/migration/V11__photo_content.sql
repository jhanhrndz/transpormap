CREATE TABLE transpormap_private.tm_photo_content (
    storage_key varchar(64) PRIMARY KEY CHECK (storage_key ~ '^[0-9a-fA-F-]{36}\.jpg$'),
    content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 5242880)
);
REVOKE ALL ON transpormap_private.tm_photo_content FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
            EXECUTE format('REVOKE ALL ON transpormap_private.tm_photo_content FROM %I', api_role);
        END IF;
    END LOOP;
END $$;
