CREATE SEQUENCE transpormap_private.tm_moderation_decision_order_seq AS bigint;

ALTER TABLE transpormap_private.tm_moderation_decision
    ADD COLUMN audit_order bigint,
    ADD COLUMN reverses_decision_id uuid;

WITH legacy_order AS (
    SELECT id, row_number() OVER (ORDER BY created_at, id) AS audit_order
    FROM transpormap_private.tm_moderation_decision
)
UPDATE transpormap_private.tm_moderation_decision decision
SET audit_order = legacy_order.audit_order
FROM legacy_order
WHERE decision.id = legacy_order.id;

SELECT pg_catalog.setval(
    'transpormap_private.tm_moderation_decision_order_seq',
    COALESCE(max(audit_order), 0) + 1,
    false
)
FROM transpormap_private.tm_moderation_decision;

ALTER TABLE transpormap_private.tm_moderation_decision
    ALTER COLUMN audit_order SET DEFAULT pg_catalog.nextval('transpormap_private.tm_moderation_decision_order_seq'),
    ALTER COLUMN audit_order SET NOT NULL,
    ADD CONSTRAINT tm_moderation_decision_audit_order_unique UNIQUE (audit_order),
    ADD CONSTRAINT tm_moderation_decision_one_reversal UNIQUE (reverses_decision_id),
    ADD CONSTRAINT tm_moderation_decision_reverses_fk FOREIGN KEY (reverses_decision_id)
        REFERENCES transpormap_private.tm_moderation_decision (id),
    ADD CONSTRAINT tm_moderation_decision_reversal_shape CHECK (
        reverses_decision_id IS NULL OR
        (reverses_decision_id <> id AND report_id IS NULL AND action <> 'dismiss')
    );

ALTER SEQUENCE transpormap_private.tm_moderation_decision_order_seq
    OWNED BY transpormap_private.tm_moderation_decision.audit_order;

CREATE INDEX tm_moderation_decision_state_timeline_idx
    ON transpormap_private.tm_moderation_decision (target_type, target_id, audit_order DESC)
    WHERE action <> 'dismiss';

CREATE INDEX tm_moderation_decision_page_idx
    ON transpormap_private.tm_moderation_decision (created_at DESC, id DESC);
