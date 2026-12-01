ALTER TABLE transpormap_private.tm_alert
    ADD COLUMN place_reference varchar(120),
    ADD CONSTRAINT tm_alert_place_reference_check
        CHECK (place_reference IS NULL OR char_length(trim(place_reference)) BETWEEN 1 AND 120);
