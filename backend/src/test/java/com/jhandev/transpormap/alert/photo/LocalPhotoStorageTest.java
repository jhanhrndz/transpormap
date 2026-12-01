package com.jhandev.transpormap.alert.photo;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.Files;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class LocalPhotoStorageTest {
    @TempDir java.nio.file.Path directory;

    @Test void generatesPrivateOpaqueNamesAndRoundTripsBytes() throws Exception {
        var storage = new LocalPhotoStorage(directory.resolve("private-photos"));
        byte[] input = { (byte) 0xff, (byte) 0xd8, (byte) 0xff, 1, 2 };

        String key = storage.save(input);

        assertTrue(key.matches("[0-9a-fA-F-]{36}\\.jpg"));
        assertArrayEquals(input, storage.read(key));
        try (var files = Files.list(directory.resolve("private-photos"))) { assertEquals(1, files.count()); }
        assertThrows(IllegalArgumentException.class, () -> storage.read("../secret.jpg"));
    }
}
