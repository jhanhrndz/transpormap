CREATE TABLE transpormap_private.tm_refresh_session (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES transpormap_private.tm_account(id),
    absolute_expires_at timestamptz NOT NULL,
    revoked_at timestamptz
);

CREATE TABLE transpormap_private.tm_refresh_token (
    id uuid PRIMARY KEY,
    session_id uuid NOT NULL REFERENCES transpormap_private.tm_refresh_session(id) ON DELETE CASCADE,
    token_hash varchar(64) NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    expires_at timestamptz NOT NULL,
    used_at timestamptz
);

CREATE INDEX tm_refresh_token_session_idx ON transpormap_private.tm_refresh_token(session_id);
