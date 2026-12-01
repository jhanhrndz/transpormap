DO $$
DECLARE extension_schema text;
BEGIN
    SELECT n.nspname INTO STRICT extension_schema
    FROM pg_catalog.pg_extension e JOIN pg_catalog.pg_namespace n ON n.oid=e.extnamespace
    WHERE e.extname='postgis';
    EXECUTE format('CREATE INDEX tm_alert_geography_idx ON transpormap_private.tm_alert USING gist ((location::%I.geography)) WHERE removed_at IS NULL AND closed_at IS NULL', extension_schema);
END $$;
