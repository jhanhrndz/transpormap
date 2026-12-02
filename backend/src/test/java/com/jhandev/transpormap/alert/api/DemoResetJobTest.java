package com.jhandev.transpormap.alert.api;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.*;

import org.junit.jupiter.api.Test;

class DemoResetJobTest {
    @Test
    void invalidatesConnectedViewsOnlyAfterResetSucceeds() throws Exception {
        DemoReset reset = mock(DemoReset.class);
        AlertEventStreams streams = mock(AlertEventStreams.class);
        var job = new DemoResetJob(reset, streams);
        job.reset();
        var order = inOrder(reset, streams);
        order.verify(reset).reset();
        order.verify(streams).invalidate();
    }

    @Test
    void doesNotInvalidateWhenResetFails() throws Exception {
        DemoReset reset = mock(DemoReset.class);
        AlertEventStreams streams = mock(AlertEventStreams.class);
        doThrow(new IllegalStateException("guard")).when(reset).reset();
        var job = new DemoResetJob(reset, streams);
        assertThrows(IllegalStateException.class, job::reset);
        verifyNoInteractions(streams);
    }
}
