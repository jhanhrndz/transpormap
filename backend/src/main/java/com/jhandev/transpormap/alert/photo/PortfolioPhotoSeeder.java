package com.jhandev.transpormap.alert.photo;

import java.io.IOException;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.HexFormat;
import java.util.Map;
import java.util.UUID;
import org.springframework.core.io.ClassPathResource;

public final class PortfolioPhotoSeeder {
    private static final Map<UUID, String> SAMPLES = Map.ofEntries(
            sample(1, "linea"), sample(2, "puebloviejo"), sample(3, "guayabetal"),
            sample(4, "demo-lodo"), sample(5, "demo-obras"), sample(7, "demo-averia"),
            sample(8, "demo-agua"), sample(9, "demo-galibo"), sample(10, "demo-obras"),
            sample(11, "demo-baches"), sample(12, "demo-averia"), sample(13, "demo-obras"),
            sample(14, "demo-choque"), sample(15, "demo-baches"), sample(19, "demo-lodo"),
            sample(20, "demo-baches"), sample(22, "demo-obras"), sample(28, "demo-lodo")
    );

    private PortfolioPhotoSeeder() {}

    private static Map.Entry<UUID, String> sample(int number, String resource) {
        return Map.entry(UUID.fromString(String.format(java.util.Locale.ROOT,"22000000-0000-4000-8000-%012d",number)), resource);
    }

    static Map<UUID, String> samples() { return SAMPLES; }

    public static void attach(Connection connection, Path directory) throws SQLException, IOException {
        try (var reserve = connection.prepareStatement("""
                    UPDATE transpormap_private.tm_alert SET photo_intent = 'available'
                    WHERE id = ? AND photo_intent = 'none'
                        AND removed_at IS NULL AND closed_at IS NULL
                    """);
             var insert = connection.prepareStatement("""
                    INSERT INTO transpormap_private.tm_alert_photo
                        (alert_id, storage_key, content_type, byte_size, sha256)
                    VALUES (?, ?, 'image/jpeg', ?, ?)
                    """);
             var existing = connection.prepareStatement("""
                    SELECT storage_key, sha256 FROM transpormap_private.tm_alert_photo WHERE alert_id = ?
                    """);
             var content = connection.prepareStatement("""
                    INSERT INTO transpormap_private.tm_photo_content(storage_key, content) VALUES (?, ?)
                    ON CONFLICT (storage_key) DO NOTHING
                    """)) {
            for (var entry : SAMPLES.entrySet()) {
                var alert = entry.getKey();
                var resource = new ClassPathResource("db/seed/photos/" + entry.getValue() + ".jpg");
                byte[] bytes = resource.getContentAsByteArray();
                String sha256 = sha256(bytes);
                String key = null;
                existing.setObject(1, alert);
                try (var row = existing.executeQuery()) {
                    if (row.next()) {
                        if (!sha256.equals(row.getString(2))) continue;
                        key = row.getString(1);
                    }
                }
                if (key == null) {
                    reserve.setObject(1, alert);
                    if (reserve.executeUpdate() == 0) continue;
                    key = UUID.randomUUID() + ".jpg";
                    insert.setObject(1, alert);
                    insert.setString(2, key);
                    insert.setInt(3, bytes.length);
                    insert.setString(4, sha256);
                    insert.executeUpdate();
                }
                content.setString(1, key);
                content.setBytes(2, bytes);
                content.executeUpdate();
            }
        }
    }

    private static String sha256(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException(exception);
        }
    }
}
