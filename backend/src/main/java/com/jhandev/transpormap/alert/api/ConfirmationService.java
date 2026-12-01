package com.jhandev.transpormap.alert.api;

import com.jhandev.transpormap.alert.ConfirmationRules;
import com.jhandev.transpormap.alert.persistence.ConfirmationRepository;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import java.util.UUID;
import org.springframework.security.oauth2.jwt.Jwt;

public class ConfirmationService {
    private final AccountRepository accounts;
    private final ConfirmationRepository confirmations;

    public ConfirmationService(AccountRepository accounts, ConfirmationRepository confirmations) {
        this.accounts=accounts; this.confirmations=confirmations;
    }
    private UUID account(Jwt jwt) {
        return accounts.findActive(jwt.getClaimAsString("iss"),jwt.getSubject())
                .orElseThrow(ConfirmationRepository.Forbidden::new).id();
    }
    public ConfirmationRules.Confirmation put(Jwt jwt, UUID id, ConfirmationRules.Choice choice) {
        return confirmations.put(account(jwt),id,choice);
    }
    public void delete(Jwt jwt,UUID id) {
        confirmations.delete(account(jwt),id);
    }
    public ConfirmationRepository.Mine findMine(Jwt jwt,UUID id) {
        return confirmations.findMine(account(jwt),id);
    }
}
