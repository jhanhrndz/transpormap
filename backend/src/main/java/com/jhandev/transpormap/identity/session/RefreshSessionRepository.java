package com.jhandev.transpormap.identity.session;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

interface RefreshSessionRepository extends JpaRepository<RefreshSession, UUID> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select session from RefreshSession session where session.id = :id")
    Optional<RefreshSession> findLocked(@Param("id") UUID id);

    @Modifying
    @Query("update RefreshSession set revokedAt = :at where accountId = :account and revokedAt is null")
    int revokeForAccount(@Param("account") UUID account, @Param("at") Instant at);
}
