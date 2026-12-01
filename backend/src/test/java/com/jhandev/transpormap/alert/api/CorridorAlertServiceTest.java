package com.jhandev.transpormap.alert.api;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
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

class CorridorAlertServiceTest {
    @Test void returnsCountAndCursorAndRejectsCursorForDifferentRoute() throws Exception {
        var accounts=mock(AccountRepository.class);var alerts=mock(AlertRepository.class);
        var id=UUID.randomUUID();var now=Instant.parse("2026-01-01T00:00:00Z");
        when(accounts.findActive("https://issuer.example.test","subject"))
                .thenReturn(Optional.of(new AccountRepository.Account(id,"Demo","USER")));
        var point=new GeoPoint(10,-74);var end=new GeoPoint(11,-75);
        var item=new AlertRepository.VisibleAlert(UUID.randomUUID(),"Título","Descripción","accident","closed","high",point,now,null,null,null,"Demo",now,now.plusSeconds(60),null,"none",0,0,null,id,null,null);
        when(alerts.map(eq(id),any(),eq(now),eq(2),isNull(),isNull())).thenReturn(new AlertRepository.MapResult(List.of(item,item),2));
        var service=new CorridorAlertService(accounts,alerts,Clock.fixed(now,ZoneOffset.UTC));
        var jwt=Jwt.withTokenValue("fixture").header("alg","none").claim("iss","https://issuer.example.test").subject("subject").build();
        var request=new CorridorAlertService.Query(point,end,null,null,"active",null,1);
        var page=service.find(jwt,request);
        assertEquals(2,page.total());assertEquals(1,page.items().size());assertNotNull(page.nextCursor());
        assertThrows(IllegalArgumentException.class,()->service.find(jwt,new CorridorAlertService.Query(point,new GeoPoint(12,-75),null,null,"active",page.nextCursor(),1)));
    }
}
