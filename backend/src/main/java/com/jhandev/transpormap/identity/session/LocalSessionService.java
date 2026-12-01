package com.jhandev.transpormap.identity.session;

import com.jhandev.transpormap.identity.AccountSuspended;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import com.jhandev.transpormap.identity.persistence.AccountRepository.Account;
import com.jhandev.transpormap.identity.persistence.AccountRepository.ModerationAccount;
import java.time.Clock;
import java.time.Instant;
import java.util.Locale;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.event.EventListener;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
@ConditionalOnProperty(name = "transpormap.auth.local.enabled", havingValue = "true")
public class LocalSessionService {
    private final AccountRepository accounts;
    private final RefreshSessionRepository sessions;
    private final RefreshTokenRepository tokens;
    private final Clock clock = Clock.systemUTC();
    private final Argon2PasswordEncoder argon2 = new Argon2PasswordEncoder(16, 32, 1, 19 * 1024, 2);
    private final String dummyArgonHash = argon2.encode(RefreshToken.generate());

    LocalSessionService(AccountRepository accounts, RefreshSessionRepository sessions, RefreshTokenRepository tokens) {
        this.accounts = accounts;
        this.sessions = sessions;
        this.tokens = tokens;
    }

    public record IssuedSession(UUID accountId, String alias, String role, String refreshToken, Instant refreshExpiresAt) {
        @Override
        public String toString() {
            return "IssuedSession[accountId=" + accountId + ", refreshExpiresAt=" + refreshExpiresAt + "]";
        }
    }

    public static class InvalidCredentials extends RuntimeException {}
    public static class InvalidRefresh extends RuntimeException {}
    public static class RegistrationConflict extends RuntimeException {}
    public static class BadRegistration extends RuntimeException {}

    @Transactional
    public IssuedSession login(String email, String password) {
        if (password == null || password.length() > 128) throw new InvalidCredentials();
        var account = accounts.findLogin(normalizeEmail(email)).orElse(null);
        boolean supported = account != null && account.passwordHash().startsWith("$argon2id$");
        boolean matches = argon2.matches(password, supported ? account.passwordHash() : dummyArgonHash);
        if (!supported || !matches || !account.active()) {
            throw new InvalidCredentials();
        }
        UUID accountId = account.account().id();
        if (accounts.lockForModeration(accountId).filter(ModerationAccount::active).isEmpty()) {
            throw new InvalidCredentials();
        }
        return openSession(accounts.findActiveById(accountId).orElseThrow(InvalidCredentials::new));
    }

    @Transactional
    public IssuedSession register(String email, String password, String alias) {
        String normalizedEmail = normalizeEmail(email);
        String cleanedAlias = alias == null ? "" : alias.strip();
        int aliasLength = cleanedAlias.codePointCount(0, cleanedAlias.length());
        if (normalizedEmail.isEmpty() || normalizedEmail.length() > 254
                || password == null || password.length() < 12 || password.length() > 128
                || aliasLength < 2 || aliasLength > 80 || cleanedAlias.codePoints().anyMatch(Character::isISOControl)) {
            throw new BadRegistration();
        }
        Account account;
        try {
            account = accounts.register(normalizedEmail, cleanedAlias, argon2.encode(password));
        } catch (DataIntegrityViolationException exception) {
            throw new RegistrationConflict();
        }
        return openSession(account);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED, noRollbackFor = InvalidRefresh.class)
    public IssuedSession refresh(String refreshToken) {
        String hash = RefreshToken.digest(refreshToken);
        if (hash == null) throw new InvalidRefresh();
        UUID accountId = tokens.findAccountId(hash).orElseThrow(InvalidRefresh::new);
        // Suspension acquires these locks in the same order as refresh and login.
        if (accounts.lockForModeration(accountId).filter(ModerationAccount::active).isEmpty()) {
            throw new InvalidRefresh();
        }
        var session = lockSession(hash);
        var now = clock.instant();
        if (!session.isActive(now)) throw new InvalidRefresh();
        var current = tokens.findByTokenHash(hash).orElseThrow(InvalidRefresh::new);
        if (current.wasUsed()) {
            session.revoke(now);
            throw new InvalidRefresh();
        }
        if (current.isExpired(now)) throw new InvalidRefresh();
        var account = accounts.findActiveById(accountId).orElseThrow(InvalidRefresh::new);
        current.markUsed(now);
        return issue(session, account, now);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void logout(String refreshToken) {
        String hash = RefreshToken.digest(refreshToken);
        if (hash != null) {
            tokens.findSessionId(hash).flatMap(sessions::findLocked).ifPresent(session -> session.revoke(clock.instant()));
        }
    }

    @EventListener
    @Transactional(propagation = Propagation.MANDATORY)
    public void onAccountSuspended(AccountSuspended event) {
        sessions.revokeForAccount(event.accountId(), event.occurredAt());
    }

    private RefreshSession lockSession(String hash) {
        if (hash == null) throw new InvalidRefresh();
        return tokens.findSessionId(hash).flatMap(sessions::findLocked).orElseThrow(InvalidRefresh::new);
    }

    private IssuedSession openSession(Account account) {
        var now = clock.instant();
        var session = sessions.save(new RefreshSession(account.id(), now));
        return issue(session, account, now);
    }

    private IssuedSession issue(RefreshSession session, Account account, Instant now) {
        String refreshToken = RefreshToken.generate();
        Instant expiry = RefreshToken.expiresAt(now, session.absoluteExpiresAt());
        tokens.save(new RefreshToken(session, RefreshToken.digest(refreshToken), expiry));
        return new IssuedSession(account.id(), account.alias(), account.role(), refreshToken, expiry);
    }

    private static String normalizeEmail(String email) {
        return email == null ? "" : email.strip().toLowerCase(Locale.ROOT);
    }
}
