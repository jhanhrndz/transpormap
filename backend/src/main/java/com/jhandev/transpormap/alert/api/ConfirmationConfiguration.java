package com.jhandev.transpormap.alert.api;

import com.jhandev.transpormap.alert.persistence.ConfirmationRepository;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
@ConditionalOnProperty(name="transpormap.api.enabled", havingValue="true")
class ConfirmationConfiguration {
    @Bean ConfirmationService confirmationService(ConfirmationRepository confirmations, AccountRepository accounts) {
        return new ConfirmationService(accounts, confirmations);
    }
}
