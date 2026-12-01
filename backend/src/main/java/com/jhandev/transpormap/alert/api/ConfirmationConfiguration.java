package com.jhandev.transpormap.alert.api;

import com.jhandev.transpormap.alert.persistence.JdbcConfirmationRepository;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import java.time.Clock;
import javax.sql.DataSource;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
@ConditionalOnProperty(name="transpormap.api.enabled", havingValue="true")
class ConfirmationConfiguration {
    @Bean ConfirmationService confirmationService(DataSource source, AccountRepository accounts) {
        return new ConfirmationService(accounts, new JdbcConfirmationRepository(source, Clock.systemUTC()));
    }
}
