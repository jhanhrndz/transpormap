package com.jhandev.transpormap;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.*;

import java.sql.Connection;
import java.sql.SQLException;
import javax.sql.DataSource;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;

class HealthReadinessTest {
    @Test
    void reportsUnavailableWhenDatabaseCannotBeReached() throws Exception {
        @SuppressWarnings("unchecked") ObjectProvider<DataSource> sources = mock(ObjectProvider.class);
        DataSource source = mock(DataSource.class);
        when(sources.getIfAvailable()).thenReturn(source);
        when(source.getConnection()).thenThrow(new SQLException("unavailable"));
        var response = new HealthController(sources).health();
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, response.getStatusCode());
        assertEquals("down", response.getBody().get("status"));
    }

    @Test
    void reportsReadyWhenDatabaseConnectionIsValid() throws Exception {
        @SuppressWarnings("unchecked") ObjectProvider<DataSource> sources = mock(ObjectProvider.class);
        DataSource source = mock(DataSource.class);
        Connection connection = mock(Connection.class);
        when(sources.getIfAvailable()).thenReturn(source);
        when(source.getConnection()).thenReturn(connection);
        when(connection.isValid(2)).thenReturn(true);
        var response = new HealthController(sources).health();
        assertEquals(HttpStatus.OK, response.getStatusCode());
        verify(connection).close();
    }
}
