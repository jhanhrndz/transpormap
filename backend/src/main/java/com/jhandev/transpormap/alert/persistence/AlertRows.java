package com.jhandev.transpormap.alert.persistence;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

interface AlertRows extends JpaRepository<AlertEntity, UUID> {
    List<AlertEntity> findByAuthorIdAndClientReportIdOrAuthorIdAndIdempotencyKey(
            UUID author, UUID clientReportId, UUID keyAuthor, String idempotencyKey);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("from AlertEntity where id = :id")
    Optional<AlertEntity> findForPhoto(UUID id);

    @Query("select count(a), min(a.receivedAt) from AlertEntity a where a.authorId = :author and a.receivedAt > :since")
    jakarta.persistence.Tuple publicationWindow(UUID author, Instant since);
}
