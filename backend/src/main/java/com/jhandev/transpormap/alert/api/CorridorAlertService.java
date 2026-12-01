package com.jhandev.transpormap.alert.api;

import com.jhandev.transpormap.alert.AlertSearch;
import com.jhandev.transpormap.alert.GeoPoint;
import com.jhandev.transpormap.alert.persistence.AlertRepository;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import java.nio.charset.StandardCharsets;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import org.springframework.security.oauth2.jwt.Jwt;

public final class CorridorAlertService {
    public record Query(GeoPoint start,GeoPoint end,String category,String severity,String status,String cursor,Integer limit) {}
    public record Page(List<AlertApplicationService.View> items,long total,String nextCursor) {}
    private final AccountRepository accounts;
    private final AlertRepository alerts;
    private final Clock clock;
    public CorridorAlertService(AccountRepository accounts,AlertRepository alerts,Clock clock) {
        this.accounts=accounts;this.alerts=alerts;this.clock=clock;
    }
    public Page find(Jwt jwt,Query query) throws SQLException {
        if(query==null) throw new IllegalArgumentException("Corredor obligatorio");
        int limit=query.limit()==null?25:query.limit();
        if(limit<1 || limit>100) throw new IllegalArgumentException("Límite inválido");
        var corridor=new AlertSearch.Corridor(query.start(),query.end());
        var search=new AlertSearch(new AlertSearch.Bounds(-90,-180,90,180),null,corridor,
                query.category(),query.severity(),query.status());
        String identity=query.start().latitude()+"|"+query.start().longitude()+"|"+query.end().latitude()+"|"+query.end().longitude()
                +"|"+optional(query.category())+"|"+optional(query.severity())+"|"+optional(query.status());
        Instant before=null;UUID beforeId=null;
        if(query.cursor()!=null) {
            try {
                if(query.cursor().length()>500) throw new IllegalArgumentException();
                String decoded=new String(Base64.getUrlDecoder().decode(query.cursor()),StandardCharsets.UTF_8);
                String prefix=identity+"|";
                if(!decoded.startsWith(prefix)) throw new IllegalArgumentException();
                String[] fields=decoded.substring(prefix.length()).split("\\|",-1);
                if(fields.length!=2) throw new IllegalArgumentException();
                before=Instant.parse(fields[0]);beforeId=UUID.fromString(fields[1]);
            } catch(RuntimeException e) { throw new IllegalArgumentException("Cursor inválido"); }
        }
        UUID account=accounts.findActive(jwt.getClaimAsString("iss"),jwt.getSubject())
                .orElseThrow(AlertApplicationService.Forbidden::new).id();
        var now=clock.instant();var result=alerts.map(account,search,now,limit+1,before,beforeId);
        boolean more=result.items().size()>limit;var selected=more?result.items().subList(0,limit):result.items();
        String cursor=null;
        if(more) {
            var last=selected.getLast();
            cursor=Base64.getUrlEncoder().withoutPadding().encodeToString((identity+"|"+last.receivedAt()+"|"+last.id()).getBytes(StandardCharsets.UTF_8));
        }
        var mapper=new AlertApplicationService(accounts,alerts,clock);
        return new Page(selected.stream().map(a->mapper.viewAt(a,account,now)).toList(),result.total(),cursor);
    }
    private static String optional(String value) { return value==null ? "~" : value; }
}
