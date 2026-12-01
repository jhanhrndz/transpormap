package com.jhandev.transpormap.alert.api;

import com.jhandev.transpormap.alert.persistence.AlertRepository;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import java.time.Clock;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
@ConditionalOnProperty(name="transpormap.api.enabled",havingValue="true")
class NearbyAlertConfiguration {
    @Bean NearbyAlertService nearbyAlertService(AlertRepository alerts, AccountRepository accounts) {
        return new NearbyAlertService(accounts, alerts, Clock.systemUTC());
    }
    @Bean MapAlertService mapAlertService(AlertRepository alerts, AccountRepository accounts) {
        return new MapAlertService(accounts,alerts,Clock.systemUTC());
    }
    @Bean CorridorAlertService corridorAlertService(AlertRepository alerts, AccountRepository accounts) {
        return new CorridorAlertService(accounts,alerts,Clock.systemUTC());
    }
}
