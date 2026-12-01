package com.jhandev.transpormap.alert.photo;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.nio.file.Files;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import javax.sql.DataSource;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class PostgresPhotoStorageTest {
    @TempDir java.nio.file.Path directory;

    @Test void readsLegacyFileWhenDatabaseHasNoBytes() throws Exception {
        var source = mock(DataSource.class);
        var connection = mock(Connection.class);
        var query = mock(PreparedStatement.class);
        var result = mock(ResultSet.class);
        when(source.getConnection()).thenReturn(connection);
        when(connection.prepareStatement(anyString())).thenReturn(query);
        when(query.executeQuery()).thenReturn(result);
        var legacy = new LocalPhotoStorage(directory);
        byte[] content = {1, 2, 3};
        String key = legacy.save(content);

        var storage = new PostgresPhotoStorage(source, legacy);
        assertArrayEquals(content, storage.read(key));
        assertTrue(Files.exists(directory.resolve(key)));
    }

    @Test void readsDatabaseBytesWithoutLocalFile() throws Exception {
        var source = mock(DataSource.class);
        var connection = mock(Connection.class);
        var query = mock(PreparedStatement.class);
        var result = mock(ResultSet.class);
        when(source.getConnection()).thenReturn(connection);
        when(connection.prepareStatement(anyString())).thenReturn(query);
        when(query.executeQuery()).thenReturn(result);
        when(result.next()).thenReturn(true);
        when(result.getBytes(1)).thenReturn(new byte[] {4, 5});

        var storage = new PostgresPhotoStorage(source, new LocalPhotoStorage(directory));
        assertArrayEquals(new byte[] {4, 5}, storage.read("11111111-1111-4111-8111-111111111111.jpg"));
    }
}
