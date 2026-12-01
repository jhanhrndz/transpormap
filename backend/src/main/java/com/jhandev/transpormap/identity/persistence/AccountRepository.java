package com.jhandev.transpormap.identity.persistence;

import java.util.Optional;
import java.util.UUID;

public interface AccountRepository {
    String LOCAL_ISSUER = "urn:transpormap:local";

    record Account(UUID id, String alias, String role) {}
    record LoginAccount(Account account, String passwordHash, boolean active) {}
    record ModerationAccount(String role, String state) {
        public boolean active() { return "ACTIVE".equals(state); }
    }

    Optional<Account> findActive(String issuer, String subject);
    Optional<Account> updateAlias(String issuer, String subject, String alias);
    Optional<Account> findActiveById(UUID id);
    Optional<Account> lockActive(UUID id);
    Optional<LoginAccount> findLogin(String normalizedEmail);
    Account register(String normalizedEmail, String alias, String passwordHash);
    Optional<ModerationAccount> lockForModeration(UUID id);
    void setSuspended(UUID id, boolean suspended);
}
