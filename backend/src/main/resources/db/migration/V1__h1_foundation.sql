CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;
CREATE SCHEMA IF NOT EXISTS transpormap_private;
REVOKE ALL ON SCHEMA transpormap_private FROM PUBLIC;

-- Resolve PostGIS only through the schema where the installed extension lives.
SELECT set_config('search_path', format('pg_catalog,transpormap_private,%I', n.nspname), true)
FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='postgis';

CREATE TABLE transpormap_private.tm_account (
    id uuid PRIMARY KEY,
    issuer text NOT NULL CHECK (length(trim(issuer)) > 0),
    subject text NOT NULL CHECK (length(trim(subject)) > 0),
    alias text NOT NULL CHECK (length(trim(alias)) > 0),
    state text NOT NULL CHECK (state IN ('ACTIVE', 'SUSPENDED')),
    role text NOT NULL CHECK (role IN ('USER', 'ADMIN')),
    CONSTRAINT tm_account_identity_unique UNIQUE (issuer, subject)
);

CREATE TABLE transpormap_private.tm_alert (
    id uuid PRIMARY KEY,
    author_id uuid NOT NULL REFERENCES transpormap_private.tm_account (id),
    client_report_id uuid NOT NULL,
    idempotency_key varchar(128) NOT NULL CHECK (char_length(idempotency_key) >= 16),
    request_hash char(64) NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
    title text NOT NULL CHECK (char_length(title) BETWEEN 5 AND 100),
    description text NOT NULL CHECK (char_length(description) BETWEEN 10 AND 500),
    category text NOT NULL CHECK (category IN ('poor_road', 'full_closure', 'partial_closure',
        'accident', 'landslide_flood', 'roadworks', 'freight_restriction')),
    impact text NOT NULL CHECK (impact IN ('open', 'partial', 'closed', 'unknown')),
    severity text NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'unknown')),
    location geometry(Point, 4326) NOT NULL CHECK (NOT ST_IsEmpty(location)
        AND ST_X(location) BETWEEN -180 AND 180 AND ST_Y(location) BETWEEN -90 AND 90),
    observed_at timestamptz NOT NULL,
    received_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    photo_intent text NOT NULL CHECK (photo_intent IN ('none', 'pending')),
    road_name text,
    segment_start geometry(Point, 4326),
    segment_end geometry(Point, 4326),
    closed_at timestamptz,
    removed_at timestamptz,
    CONSTRAINT tm_alert_author_report_unique UNIQUE (author_id, client_report_id),
    CONSTRAINT tm_alert_author_key_unique UNIQUE (author_id, idempotency_key)
);

CREATE INDEX tm_alert_location_idx ON transpormap_private.tm_alert USING gist (location);
CREATE INDEX tm_alert_visible_time_idx ON transpormap_private.tm_alert (received_at DESC, id DESC) WHERE removed_at IS NULL;

REVOKE ALL ON ALL TABLES IN SCHEMA transpormap_private FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
            EXECUTE format('REVOKE ALL ON SCHEMA transpormap_private FROM %I',api_role);
            EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA transpormap_private FROM %I',api_role);
        END IF;
    END LOOP;
END $$;
