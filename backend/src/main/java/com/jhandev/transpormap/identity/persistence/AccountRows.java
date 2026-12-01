package com.jhandev.transpormap.identity.persistence;

import jakarta.persistence.LockModeType;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

interface AccountRows extends JpaRepository<AccountEntity, UUID> {
    interface Summary {
        UUID getId();
        String getAlias();
        String getRole();

        default AccountRepository.Account account() {
            return new AccountRepository.Account(getId(), getAlias(), getRole());
        }
    }

    interface Login extends Summary {
        String getState();
        String getPasswordHash();
    }

    Optional<Summary> findSummaryByIssuerAndSubjectAndState(String issuer, String subject, String state);

    Optional<Summary> findSummaryByIdAndState(UUID id, String state);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<AccountEntity> findByIssuerAndSubjectAndState(String issuer, String subject, String state);

    @Lock(LockModeType.PESSIMISTIC_READ)
    Optional<AccountEntity> findByIdAndState(UUID id, String state);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("from AccountEntity where id = :id")
    Optional<AccountEntity> findForModeration(UUID id);

    @Query("""
            select a.id as id, a.alias as alias, a.role as role, a.state as state,
                   c.passwordHash as passwordHash
            from LocalCredentialEntity c join AccountEntity a on a.id = c.accountId
            where c.email = :email
            """)
    Optional<Login> findLoginByEmail(String email);
}
