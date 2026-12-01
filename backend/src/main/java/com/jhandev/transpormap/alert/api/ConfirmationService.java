package com.jhandev.transpormap.alert.api;

import com.jhandev.transpormap.alert.ConfirmationRules;
import com.jhandev.transpormap.alert.persistence.JdbcConfirmationRepository;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import java.sql.SQLException;
import java.util.UUID;
import org.springframework.security.oauth2.jwt.Jwt;

public class ConfirmationService {
    private final AccountRepository accounts;
    private final JdbcConfirmationRepository confirmations;

    public ConfirmationService(AccountRepository accounts, JdbcConfirmationRepository confirmations) {
        this.accounts=accounts; this.confirmations=confirmations;
    }
    private UUID account(Jwt jwt) throws SQLException {
        return accounts.findActive(jwt.getClaimAsString("iss"),jwt.getSubject())
                .orElseThrow(JdbcConfirmationRepository.Forbidden::new).id();
    }
    public ConfirmationRules.Confirmation put(Jwt jwt, UUID id, ConfirmationRules.Choice choice) throws SQLException {
        return confirmations.put(account(jwt),id,choice);
    }
    public void delete(Jwt jwt,UUID id) throws SQLException {
        confirmations.delete(account(jwt),id);
    }
    public JdbcConfirmationRepository.Mine findMine(Jwt jwt,UUID id) throws SQLException {
        return confirmations.findMine(account(jwt),id);
    }
}
