package com.jhandev.transpormap.alert.api;

import com.jhandev.transpormap.alert.AlertSearch;
import com.jhandev.transpormap.alert.persistence.AlertRepository;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import java.sql.SQLException;
import java.time.Clock;
import java.util.List;
import java.util.UUID;
import org.springframework.security.oauth2.jwt.Jwt;

public final class MapAlertService {
    private static final int LIMIT=500;
    public record MapResponse(List<AlertApplicationService.View> items,long total,boolean truncated) {}
    private final AccountRepository accounts;
    private final AlertRepository alerts;
    private final Clock clock;
    public MapAlertService(AccountRepository accounts,AlertRepository alerts,Clock clock) {
        this.accounts=accounts;this.alerts=alerts;this.clock=clock;
    }
    public MapResponse map(Jwt jwt,AlertSearch search) throws SQLException {
        if(search==null || search.bounds()==null) throw new IllegalArgumentException("Límites del mapa obligatorios");
        UUID account=accounts.findActive(jwt.getClaimAsString("iss"),jwt.getSubject())
                .orElseThrow(AlertApplicationService.Forbidden::new).id();
        var now=clock.instant();var result=alerts.map(account,search,now,LIMIT);
        var mapper=new AlertApplicationService(accounts,alerts,clock);
        return new MapResponse(result.items().stream().map(a -> mapper.viewAt(a,account,now)).toList(),
                result.total(),result.total()>result.items().size());
    }
}
