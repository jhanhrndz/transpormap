package com.jhandev.transpormap.identity;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;

class AccountProfileServiceTest {
    private Jwt jwt() {
        return Jwt.withTokenValue("synthetic").header("alg", "none")
                .claim("iss", AccountRepository.LOCAL_ISSUER).subject("subject").claim("role", "ADMIN").build();
    }

    @Test void profileUsesDatabaseRoleAndAlias() {
        var repo = mock(AccountRepository.class);
        var account = new AccountRepository.Account(UUID.randomUUID(), "Conductor", "USER");
        when(repo.findActive(AccountRepository.LOCAL_ISSUER, "subject")).thenReturn(Optional.of(account));
        var profile = new AccountProfileService(repo).me(jwt());
        assertEquals(account.id(), profile.id());
        assertEquals("Conductor", profile.alias());
        assertEquals("user", profile.role());
    }

    @Test void missingOrSuspendedAccountCannotReadProfile() {
        var repo = mock(AccountRepository.class);
        when(repo.findActive(AccountRepository.LOCAL_ISSUER, "subject")).thenReturn(Optional.empty());
        assertThrows(AccountProfileService.Forbidden.class, () -> new AccountProfileService(repo).me(jwt()));
    }

    @Test void activeUserCanChangeOnlyTheirOwnAlias() throws Exception {
        var repo=mock(AccountRepository.class); var service=new AccountProfileService(repo);
        var account=new AccountRepository.Account(UUID.randomUUID(),"Nuevo nombre","USER");
        when(repo.updateAlias(AccountRepository.LOCAL_ISSUER,"subject","Nuevo nombre")).thenReturn(Optional.of(account));
        var profile=service.updateAlias(jwt(),"Nuevo nombre");
        assertEquals(account.id(),profile.id());
        assertEquals("Nuevo nombre",profile.alias());
        assertEquals("user",profile.role());
        verify(repo).updateAlias(AccountRepository.LOCAL_ISSUER,"subject","Nuevo nombre");
    }

    @Test void invalidAliasIsRejectedBeforeUpdatingAccount() throws Exception {
        var repo=mock(AccountRepository.class); var service=new AccountProfileService(repo);
        assertThrows(IllegalArgumentException.class,() -> service.updateAlias(jwt()," "));
        verifyNoInteractions(repo);
    }

    @Test void suspendedAccountCannotChangeAlias() throws Exception {
        var repo=mock(AccountRepository.class); var service=new AccountProfileService(repo);
        when(repo.updateAlias(AccountRepository.LOCAL_ISSUER,"subject","Otro nombre")).thenReturn(Optional.empty());
        assertThrows(AccountProfileService.Forbidden.class,() -> service.updateAlias(jwt(),"Otro nombre"));
    }
}
