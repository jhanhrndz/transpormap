package com.jhandev.transpormap.alert.api;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.jhandev.transpormap.alert.AlertSearch;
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

class MapAlertServiceTest {
    @Test void mapReportsTotalAndTruncationWithoutLeakingAnotherAccount() throws Exception {
        var accounts=mock(AccountRepository.class);var alerts=mock(AlertRepository.class);
        UUID id=UUID.randomUUID();var now=Instant.parse("2026-01-01T00:00:00Z");
        when(accounts.findActive("https://issuer.example.test","subject"))
                .thenReturn(Optional.of(new AccountRepository.Account(id,"Demo","USER")));
        var search=new AlertSearch(new AlertSearch.Bounds(-5,-80,13,-66),null,null,"accident",null,"active");
        when(alerts.map(id,search,now,500)).thenReturn(new AlertRepository.MapResult(List.of(),501));
        var jwt=Jwt.withTokenValue("synthetic").header("alg","none").claim("iss","https://issuer.example.test").subject("subject").build();
        var result=new MapAlertService(accounts,alerts,Clock.fixed(now,ZoneOffset.UTC)).map(jwt,search);
        assertEquals(501,result.total());assertTrue(result.truncated());verify(alerts).map(id,search,now,500);
    }
    @Test void mapRequiresBounds() {
        var service=new MapAlertService(mock(AccountRepository.class),mock(AlertRepository.class),Clock.systemUTC());
        assertThrows(IllegalArgumentException.class,()->service.map(null,new AlertSearch(null,new GeoPoint(10,-74),null,null,null,null)));
    }
}
