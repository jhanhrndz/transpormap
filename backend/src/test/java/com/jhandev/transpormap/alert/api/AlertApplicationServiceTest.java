package com.jhandev.transpormap.alert.api;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.jhandev.transpormap.alert.persistence.AlertRepository;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import java.util.List;
import com.jhandev.transpormap.alert.GeoPoint;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;

class AlertApplicationServiceTest {
    @Test
    void validatesAndForwardsListFilters() throws Exception {
        var accounts=mock(AccountRepository.class);var alerts=mock(AlertRepository.class);
        var now=Instant.parse("2026-01-01T00:00:00Z");var accountId=UUID.randomUUID();
        when(accounts.findActive("https://issuer.example.test","subject"))
                .thenReturn(Optional.of(new AccountRepository.Account(accountId,"Demo","USER")));
        when(alerts.listVisible(accountId,21,null,null,"accident","high")).thenReturn(List.of());
        var service=new AlertApplicationService(accounts,alerts,Clock.fixed(now,ZoneOffset.UTC));
        var jwt=Jwt.withTokenValue("synthetic").header("alg","none").claim("iss","https://issuer.example.test").subject("subject").build();
        assertTrue(service.list(jwt,20,null,"accident","high").items().isEmpty());
        verify(alerts).listVisible(accountId,21,null,null,"accident","high");
        assertThrows(IllegalArgumentException.class,()->service.list(jwt,20,null,"BAD",null));
    }
    @Test
    void rejectsMissingLocalAccountRegardlessOfJwtClaims() throws Exception {
        var accounts=mock(AccountRepository.class);
        var alerts=mock(AlertRepository.class);
        var service=new AlertApplicationService(accounts,alerts,Clock.fixed(Instant.parse("2026-01-01T00:00:00Z"),ZoneOffset.UTC));
        var jwt=Jwt.withTokenValue("synthetic").header("alg","none")
                .claim("iss","https://issuer.example.test").subject("subject").claim("role","admin").build();
        when(accounts.findActive("https://issuer.example.test","subject")).thenReturn(Optional.empty());
        assertThrows(AlertApplicationService.Forbidden.class, () -> service.list(jwt,10));
        verifyNoInteractions(alerts);
    }

    @Test
    void returnsCursorWithoutLosingTheExtraResult() throws Exception {
        var accounts=mock(AccountRepository.class);
        var alerts=mock(AlertRepository.class);
        Instant now=Instant.parse("2026-01-01T00:00:00Z");
        var service=new AlertApplicationService(accounts,alerts,Clock.fixed(now,ZoneOffset.UTC));
        var jwt=Jwt.withTokenValue("synthetic").header("alg","none")
                .claim("iss","https://issuer.example.test").subject("subject").build();
        var accountId=UUID.randomUUID();
        when(accounts.findActive("https://issuer.example.test","subject"))
                .thenReturn(Optional.of(new AccountRepository.Account(accountId,"Demo","USER")));
        var first=new AlertRepository.VisibleAlert(UUID.randomUUID(),"Título", "Descripción", "accident",
                "closed","unknown",new GeoPoint(10,-74),now,null,null,null,"Demo",now,now.plusSeconds(60),null,"none",3,1,now,accountId,null,null);
        var second=new AlertRepository.VisibleAlert(UUID.randomUUID(),"Título dos", "Descripción", "accident",
                "closed","unknown",new GeoPoint(10,-74),now,null,null,null,"Demo",now.minusSeconds(1),now.plusSeconds(60),null,"none",0,0,null,UUID.randomUUID(),"still_active",now);
        when(alerts.listVisible(accountId,2,null,null)).thenReturn(List.of(first,second));
        when(alerts.listVisible(accountId,2,first.receivedAt(),first.id())).thenReturn(List.of(second));
        var page=service.list(jwt,1,null);
        assertEquals(first.id(),page.items().getFirst().id());
        assertEquals(3,page.items().getFirst().stillActiveCount());
        assertEquals(1,page.items().getFirst().noLongerActiveCount());
        assertEquals(now,page.items().getFirst().latestConfirmationAt());
        assertTrue(page.items().getFirst().isAuthor());
        assertNull(page.items().getFirst().myConfirmation());
        assertNotNull(page.nextCursor());
        assertThrows(IllegalArgumentException.class,()->service.list(jwt,1,page.nextCursor(),"accident",null));
        var next=service.list(jwt,1,page.nextCursor());
        assertEquals(second.id(),next.items().getFirst().id());
        assertFalse(next.items().getFirst().isAuthor());
        assertEquals("still_active",next.items().getFirst().myConfirmation().value());
        assertNull(next.nextCursor());
    }
}
