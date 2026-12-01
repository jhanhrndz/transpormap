package com.jhandev.transpormap.alert.persistence;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

interface AlertRows extends JpaRepository<AlertEntity, UUID> {
    List<AlertEntity> findByAuthorIdAndClientReportIdOrAuthorIdAndIdempotencyKey(
            UUID author, UUID clientReportId, UUID keyAuthor, String idempotencyKey);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("from AlertEntity where id = :id")
    Optional<AlertEntity> findLocked(UUID id);

    @Lock(LockModeType.PESSIMISTIC_READ)
    @Query("from AlertEntity where id = :id and removedAt is null")
    Optional<AlertEntity> findShared(UUID id);

    @Query("select count(a), min(a.receivedAt) from AlertEntity a where a.authorId = :author and a.receivedAt > :since")
    jakarta.persistence.Tuple publicationWindow(UUID author, Instant since);

    @Modifying
    @Query("""
            update AlertEntity a set a.expiredAt = a.expiresAt
            where a.expiresAt <= :now and a.closedAt is null and a.expiredAt is null and a.removedAt is null
            """)
    int markExpired(Instant now);

    @Query("""
            select count(a) from AlertEntity a
            where a.authorId = :account and a.removedAt is null and exists (
                select 1 from AlertConfirmationEntity c
                where c.alertId = a.id and c.voterId <> :account and c.value = 'still_active')
            """)
    long countConfirmedOwnAlerts(UUID account);
}
