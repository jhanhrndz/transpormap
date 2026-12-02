package com.jhandev.transpormap.alert.api;

import javax.sql.DataSource;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.Scheduled;

@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(name = "transpormap.demo.reset.enabled", havingValue = "true")
class DemoResetJob {
    private final DemoReset reset;
    private final AlertEventStreams streams;

    @Autowired
    DemoResetJob(DataSource source,
                 @Value("${transpormap.demo.reset.database:}") String database,
                 @Value("${transpormap.demo.reset.marker:}") String marker,
                 ObjectProvider<AlertEventStreams> streams) {
        reset = new DemoReset(source, true, database, marker);
        this.streams = streams.getIfAvailable();
    }

    DemoResetJob(DemoReset reset, AlertEventStreams streams) {
        this.reset = reset;
        this.streams = streams;
    }

    @Scheduled(fixedDelayString = "${transpormap.demo.reset.interval:PT24H}", initialDelayString = "${transpormap.demo.reset.initial-delay:PT5S}")
    void reset() throws Exception {
        reset.reset();
        if (streams != null) streams.invalidate();
    }
}
