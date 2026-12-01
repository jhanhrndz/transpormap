CREATE INDEX tm_alert_author_history_idx
    ON transpormap_private.tm_alert (author_id, received_at DESC, id DESC);
