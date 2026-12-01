package com.jhandev.transpormap.alert.photo;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.UUID;

public final class LocalPhotoStorage implements PhotoStorage {
    private final Path directory;
    public LocalPhotoStorage(Path directory) { this.directory = directory.toAbsolutePath().normalize(); }

    public String save(byte[] content) throws IOException {
        Files.createDirectories(directory);
        Path temporary = Files.createTempFile(directory, ".photo-", ".tmp");
        String key = UUID.randomUUID() + ".jpg";
        Path target = resolve(key);
        try {
            Files.write(temporary, content);
            try { Files.move(temporary, target, StandardCopyOption.ATOMIC_MOVE); }
            catch (java.nio.file.AtomicMoveNotSupportedException e) { Files.move(temporary, target); }
            return key;
        } finally { Files.deleteIfExists(temporary); }
    }

    public byte[] read(String key) throws IOException { return Files.readAllBytes(resolve(key)); }
    public void delete(String key) throws IOException { Files.deleteIfExists(resolve(key)); }

    private Path resolve(String key) {
        if (key == null || !key.matches("[0-9a-fA-F-]{36}\\.jpg")) throw new IllegalArgumentException("Identificador de foto inválido.");
        Path result = directory.resolve(key).normalize();
        if (!result.getParent().equals(directory)) throw new IllegalArgumentException("Identificador de foto inválido.");
        return result;
    }
}
