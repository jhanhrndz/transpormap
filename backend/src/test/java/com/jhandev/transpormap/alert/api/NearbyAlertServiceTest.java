package com.jhandev.transpormap.alert.api;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.jhandev.transpormap.alert.GeoPoint;
import com.jhandev.transpormap.alert.persistence.AlertRepository;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;

class NearbyAlertServiceTest {
    @Test void defaultsToTwentyKilometersAndRejectsInvalidRequests() throws Exception {
        var accounts=mock(AccountRepository.class);
        var alerts=mock(AlertRepository.class);
        var id=UUID.randomUUID(); var now=Instant.parse("2026-01-01T00:00:00Z");
        when(accounts.findActive("https://issuer.example.test","subject"))
                .thenReturn(Optional.of(new AccountRepository.Account(id,"Demo","USER")));
        when(alerts.nearby(eq(id),any(),eq(20000),eq(now),eq(26),isNull(),isNull())).thenReturn(List.of());
        var service=new NearbyAlertService(accounts,alerts,Clock.fixed(now,ZoneOffset.UTC));
        var jwt=Jwt.withTokenValue("fixture").header("alg","none").claim("iss","https://issuer.example.test").subject("subject").build();
        assertTrue(service.find(jwt,new NearbyAlertService.Query(new GeoPoint(10,-74),null,null,null,null,null,null)).items().isEmpty());
        assertThrows(IllegalArgumentException.class,()->service.find(jwt,new NearbyAlertService.Query(new GeoPoint(10,-74),0,null,null,null,null,null)));
        assertThrows(IllegalArgumentException.class,()->service.find(jwt,new NearbyAlertService.Query(new GeoPoint(10,-74),100001,null,null,null,null,null)));
        assertThrows(IllegalArgumentException.class,()->service.find(jwt,new NearbyAlertService.Query(new GeoPoint(10,-74),20000,"invalid",null,null,null,null)));
        assertThrows(IllegalArgumentException.class,()->service.find(jwt,new NearbyAlertService.Query(new GeoPoint(10,-74),20000,null,"closed",null,null,null)));
    }
    @Test void forwardsValidatedCategoryAndSeverity() throws Exception {
        var accounts=mock(AccountRepository.class);var alerts=mock(AlertRepository.class);
        var id=UUID.randomUUID();var now=Instant.parse("2026-01-01T00:00:00Z");var point=new GeoPoint(10,-74);
        when(accounts.findActive("https://issuer.example.test","subject"))
                .thenReturn(Optional.of(new AccountRepository.Account(id,"Demo","USER")));
        when(alerts.nearby(eq(id),eq(point),eq(20000),eq(now),eq(26),isNull(),isNull(),eq("accident"),eq("high"))).thenReturn(List.of());
        var service=new NearbyAlertService(accounts,alerts,Clock.fixed(now,ZoneOffset.UTC));
        var jwt=Jwt.withTokenValue("fixture").header("alg","none").claim("iss","https://issuer.example.test").subject("subject").build();
        service.find(jwt,new NearbyAlertService.Query(point,null,"accident",null,"high",null,null));
        verify(alerts).nearby(eq(id),eq(point),eq(20000),eq(now),eq(26),isNull(),isNull(),eq("accident"),eq("high"));
    }
    @Test void evaluatesActiveStatusAtSameInstantAsSpatialQuery() throws Exception {
        var accounts=mock(AccountRepository.class);var alerts=mock(AlertRepository.class);var clock=mock(Clock.class);
        var id=UUID.randomUUID();var now=Instant.parse("2026-01-01T00:00:00Z");var point=new GeoPoint(10,-74);
        when(clock.instant()).thenReturn(now,now.plusSeconds(1));
        when(accounts.findActive("https://issuer.example.test","subject"))
                .thenReturn(Optional.of(new AccountRepository.Account(id,"Demo","USER")));
        var record=new AlertRepository.VisibleAlert(UUID.randomUUID(),"Título","Descripción","accident","closed","high",point,now,null,null,null,"Demo",now,now.plusNanos(1),null,"none",0,0,null,id,null,null);
        when(alerts.nearby(eq(id),eq(point),eq(20000),eq(now),eq(26),isNull(),isNull())).thenReturn(List.of(record));
        var service=new NearbyAlertService(accounts,alerts,clock);
        var jwt=Jwt.withTokenValue("fixture").header("alg","none").claim("iss","https://issuer.example.test").subject("subject").build();
        assertEquals("active",service.find(jwt,new NearbyAlertService.Query(point,null,null,null,null,null,null)).items().getFirst().status());
        verify(clock,times(1)).instant();
    }
    @Test void cursorIsBoundToCenterAndRadius() throws Exception {
        var accounts=mock(AccountRepository.class);var alerts=mock(AlertRepository.class);
        var id=UUID.randomUUID();var now=Instant.parse("2026-01-01T00:00:00Z");
        when(accounts.findActive("https://issuer.example.test","subject"))
                .thenReturn(Optional.of(new AccountRepository.Account(id,"Demo","USER")));
        var point=new GeoPoint(10,-74);
        var first=new AlertRepository.VisibleAlert(UUID.randomUUID(),"Título","Descripción","accident","closed","high",point,now,null,null,null,"Demo",now,now.plusSeconds(60),null,"none",0,0,null,id,null,null);
        var second=new AlertRepository.VisibleAlert(UUID.randomUUID(),"Título dos","Descripción","accident","closed","high",point,now,null,null,null,"Demo",now.minusSeconds(1),now.plusSeconds(60),null,"none",0,0,null,id,null,null);
        when(alerts.nearby(eq(id),eq(point),eq(20000),eq(now),eq(2),isNull(),isNull())).thenReturn(List.of(first,second));
        var service=new NearbyAlertService(accounts,alerts,Clock.fixed(now,ZoneOffset.UTC));
        var jwt=Jwt.withTokenValue("fixture").header("alg","none").claim("iss","https://issuer.example.test").subject("subject").build();
        var page=service.find(jwt,new NearbyAlertService.Query(point,20000,null,null,null,null,1));
        assertNotNull(page.nextCursor());
        assertThrows(IllegalArgumentException.class,()->service.find(jwt,new NearbyAlertService.Query(new GeoPoint(11,-74),20000,null,null,null,page.nextCursor(),1)));
        assertThrows(IllegalArgumentException.class,()->service.find(jwt,new NearbyAlertService.Query(point,30000,null,null,null,page.nextCursor(),1)));
        assertThrows(IllegalArgumentException.class,()->service.find(jwt,new NearbyAlertService.Query(point,20000,"accident",null,null,page.nextCursor(),1)));
        assertThrows(IllegalArgumentException.class,()->service.find(jwt,new NearbyAlertService.Query(point,20000,null,null,"high",page.nextCursor(),1)));
    }
}
