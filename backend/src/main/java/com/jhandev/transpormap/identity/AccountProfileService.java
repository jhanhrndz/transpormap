package com.jhandev.transpormap.identity;

import com.jhandev.transpormap.identity.persistence.AccountRepository;
import java.util.Locale;
import java.util.UUID;
import org.springframework.security.oauth2.jwt.Jwt;

public final class AccountProfileService {
    private final AccountRepository accounts;
    public static final class Forbidden extends RuntimeException {}
    public record Profile(UUID id, String alias, String role) {}

    public AccountProfileService(AccountRepository accounts) {
        this.accounts = accounts;
    }

    public Profile me(Jwt jwt) {
        return profile(accounts.findActive(jwt.getClaimAsString("iss"),jwt.getSubject()).orElseThrow(Forbidden::new));
    }
    public Profile updateAlias(Jwt jwt,String requestedAlias) {
        String alias=requestedAlias == null ? "" : requestedAlias.strip();
        int length=alias.codePointCount(0,alias.length());
        if (length<2 || length>80 || alias.codePoints().anyMatch(Character::isISOControl))
            throw new IllegalArgumentException("Alias inválido");
        return profile(accounts.updateAlias(jwt.getClaimAsString("iss"),jwt.getSubject(),alias).orElseThrow(Forbidden::new));
    }
    private static Profile profile(AccountRepository.Account account) {
        return new Profile(account.id(),account.alias(),account.role().toLowerCase(Locale.ROOT));
    }
}
