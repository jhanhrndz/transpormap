package com.jhandev.transpormap.identity.persistence;

import java.util.Optional;
import java.util.UUID;

public interface AccountRepository {
    String LOCAL_ISSUER = "urn:transpormap:local";

    record Account(UUID id, String alias, String role) {}
    record LoginAccount(Account account, String passwordHash, boolean active) {}

    Optional<Account> findActive(String issuer, String subject);
    Optional<Account> updateAlias(String issuer, String subject, String alias);
    Optional<Account> findActiveById(UUID id);
    Optional<LoginAccount> findLogin(String normalizedEmail);
    Account register(String normalizedEmail, String alias, String passwordHash);
}
