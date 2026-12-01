package com.jhandev.transpormap.identity.session;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

interface RefreshTokenRepository extends JpaRepository<RefreshToken, UUID> {
    // Load only the ID until the family lock is held. A managed token loaded earlier could contain stale usedAt.
    @Query("select token.session.id from RefreshToken token where token.tokenHash = :hash")
    Optional<UUID> findSessionId(@Param("hash") String hash);

    @Query("select token.session.accountId from RefreshToken token where token.tokenHash = :hash")
    Optional<UUID> findAccountId(@Param("hash") String hash);

    Optional<RefreshToken> findByTokenHash(String tokenHash);
}
