package com.jhandev.transpormap.alert.photo;

import java.io.IOException;
import java.sql.SQLException;
import java.util.UUID;
import javax.sql.DataSource;

public final class PostgresPhotoStorage implements PhotoStorage {
    private final DataSource source;
    private final LocalPhotoStorage legacy;

    public PostgresPhotoStorage(DataSource source, LocalPhotoStorage legacy) {
        this.source = source;
        this.legacy = legacy;
    }

    @Override public String save(byte[] content) throws IOException {
        String key = UUID.randomUUID() + ".jpg";
        try (var connection = source.getConnection();
             var statement = connection.prepareStatement("INSERT INTO transpormap_private.tm_photo_content(storage_key, content) VALUES (?, ?)")) {
            statement.setString(1, key);
            statement.setBytes(2, content);
            statement.executeUpdate();
            return key;
        } catch (SQLException e) { throw new IOException("No se pudo guardar la foto.", e); }
    }

    @Override public byte[] read(String key) throws IOException {
        validateKey(key);
        try (var connection = source.getConnection();
             var statement = connection.prepareStatement("SELECT content FROM transpormap_private.tm_photo_content WHERE storage_key = ?")) {
            statement.setString(1, key);
            try (var result = statement.executeQuery()) {
                if (result.next()) return result.getBytes(1);
            }
        } catch (SQLException e) { throw new IOException("No se pudo leer la foto.", e); }
        return legacy.read(key);
    }

    @Override public void delete(String key) throws IOException {
        validateKey(key);
        try (var connection = source.getConnection();
             var statement = connection.prepareStatement("DELETE FROM transpormap_private.tm_photo_content WHERE storage_key = ?")) {
            statement.setString(1, key);
            statement.executeUpdate();
        } catch (SQLException e) { throw new IOException("No se pudo retirar la foto.", e); }
    }

    private static void validateKey(String key) {
        if (key == null || !key.matches("[0-9a-fA-F-]{36}\\.jpg")) throw new IllegalArgumentException("Identificador de foto inválido.");
    }
}
