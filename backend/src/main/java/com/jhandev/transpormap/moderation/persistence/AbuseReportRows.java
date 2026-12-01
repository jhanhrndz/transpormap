package com.jhandev.transpormap.moderation.persistence;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

interface AbuseReportRows extends JpaRepository<AbuseReportEntity, UUID> {
    @Query("""
            select r.id from AbuseReportEntity r
            where r.reporterId = :reporterId and r.targetType = :targetType and r.targetId = :targetId
            """)
    Optional<UUID> duplicateId(UUID reporterId, String targetType, UUID targetId);

    long countByReporterIdAndCreatedAtAfter(UUID reporterId, Instant cutoff);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("from AbuseReportEntity where id = :id")
    Optional<AbuseReportEntity> findLocked(UUID id);
}
