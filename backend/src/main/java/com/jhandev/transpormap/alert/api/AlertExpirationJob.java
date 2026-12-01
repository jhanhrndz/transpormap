package com.jhandev.transpormap.alert.api;

import com.jhandev.transpormap.alert.persistence.AlertRepository;
import java.time.Clock;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

@Configuration(proxyBeanMethods = false)
@EnableScheduling
@ConditionalOnProperty(name = "transpormap.api.enabled", havingValue = "true")
class AlertExpirationJob {
    private final AlertRepository alerts;
    private final Clock clock;

    AlertExpirationJob(AlertRepository alerts, ObjectProvider<Clock> clocks) {
        this.alerts = alerts;
        this.clock = clocks.getIfAvailable(Clock::systemUTC);
    }

    @Scheduled(fixedDelayString = "${transpormap.alerts.expiration.interval:PT1M}")
    void recordExpiredAlerts() {
        alerts.markExpired(clock.instant());
    }
}
