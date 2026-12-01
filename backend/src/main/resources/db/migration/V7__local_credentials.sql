CREATE TABLE transpormap_private.tm_local_credential (
    account_id uuid PRIMARY KEY REFERENCES transpormap_private.tm_account(id),
    email text NOT NULL UNIQUE CHECK (email = lower(trim(email)) AND email <> ''),
    password_hash text NOT NULL CHECK (password_hash <> '')
);
