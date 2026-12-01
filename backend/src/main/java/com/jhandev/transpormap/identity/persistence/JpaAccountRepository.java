package com.jhandev.transpormap.identity.persistence;

import jakarta.persistence.EntityManager;
import java.util.Optional;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnExpression;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Repository
@ConditionalOnExpression("${transpormap.api.enabled:false} or ${transpormap.seed.enabled:false} or ${transpormap.auth.local.enabled:false}")
class JpaAccountRepository implements AccountRepository {
    private static final String ACTIVE = "ACTIVE";

    private final AccountRows rows;
    private final EntityManager entityManager;
    JpaAccountRepository(AccountRows rows, EntityManager entityManager) {
        this.rows = rows;
        this.entityManager = entityManager;
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<Account> findActive(String issuer, String subject) {
        if (!validIdentity(issuer, subject)) return Optional.empty();
        return rows.findSummaryByIssuerAndSubjectAndState(issuer, subject, ACTIVE).map(AccountRows.Summary::account);
    }

    @Override
    @Transactional
    public Optional<Account> updateAlias(String issuer, String subject, String alias) {
        if (!validIdentity(issuer, subject)) return Optional.empty();
        return rows.findByIssuerAndSubjectAndState(issuer, subject, ACTIVE).map(account -> {
            account.changeAlias(alias);
            return account.view();
        });
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<Account> findActiveById(UUID id) {
        return rows.findSummaryByIdAndState(id, ACTIVE).map(AccountRows.Summary::account);
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public Optional<Account> lockActive(UUID id) {
        return rows.findByIdAndState(id, ACTIVE).map(AccountEntity::view);
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<LoginAccount> findLogin(String normalizedEmail) {
        return rows.findLoginByEmail(normalizedEmail)
                .map(row -> new LoginAccount(row.account(), row.getPasswordHash(), ACTIVE.equals(row.getState())));
    }

    @Override
    @Transactional
    public Account register(String normalizedEmail, String alias, String passwordHash) {
        UUID id = UUID.randomUUID();
        var account = rows.save(new AccountEntity(id, LOCAL_ISSUER, id.toString(), alias));
        entityManager.persist(new LocalCredentialEntity(id, normalizedEmail, passwordHash));
        entityManager.flush();
        return account.view();
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public Optional<ModerationAccount> lockForModeration(UUID id) {
        return rows.findForModeration(id).map(AccountEntity::moderationView);
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void setSuspended(UUID id, boolean suspended) {
        rows.getReferenceById(id).setSuspended(suspended);
    }

    private static boolean validIdentity(String issuer, String subject) {
        return issuer != null && !issuer.isBlank() && subject != null && !subject.isBlank();
    }
}
