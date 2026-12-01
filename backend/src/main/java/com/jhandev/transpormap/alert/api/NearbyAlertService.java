package com.jhandev.transpormap.alert.api;

import com.jhandev.transpormap.alert.GeoPoint;
import com.jhandev.transpormap.alert.AlertSearch;
import com.jhandev.transpormap.alert.persistence.AlertRepository;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import java.nio.charset.StandardCharsets;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.util.Base64;
import java.util.UUID;
import org.springframework.security.oauth2.jwt.Jwt;

public class NearbyAlertService {
    public record Query(GeoPoint center,Integer radiusMeters,String category,String status,String severity,String cursor,Integer limit) {}
    private final AccountRepository accounts;
    private final AlertRepository alerts;
    private final Clock clock;
    public NearbyAlertService(AccountRepository accounts,AlertRepository alerts,Clock clock) {
        this.accounts=accounts;this.alerts=alerts;this.clock=clock;
    }
    public AlertApplicationService.Page find(Jwt jwt,Query query) throws SQLException {
        if (query == null || query.center()==null) throw new IllegalArgumentException("Centro obligatorio");
        int radius=query.radiusMeters()==null ? AlertSearch.DEFAULT_RADIUS_METERS : query.radiusMeters();
        int limit=query.limit()==null ? 25 : query.limit();
        if(limit<1 || limit>100) {
            throw new IllegalArgumentException("Filtro de cercanía no disponible o inválido");
        }
        var search=new AlertSearch(AlertSearch.WORLD,query.center(),null,
                query.category(),query.severity(),query.status(),radius);
        String identity=query.center().latitude()+"|"+query.center().longitude()+"|"+radius+"|"
                +optional(query.category())+"|"+optional(query.severity())+"|"+optional(query.status())+"|";
        Instant before=null;UUID beforeId=null;
        if(query.cursor()!=null) {
            try {
                if(query.cursor().length()>200) throw new IllegalArgumentException();
                String decoded=new String(Base64.getUrlDecoder().decode(query.cursor()),StandardCharsets.UTF_8);
                if(!decoded.startsWith(identity)) throw new IllegalArgumentException();
                String[] fields=decoded.substring(identity.length()).split("\\|",-1);
                if(fields.length!=2) throw new IllegalArgumentException();
                before=Instant.parse(fields[0]);beforeId=UUID.fromString(fields[1]);
            } catch(RuntimeException e) { throw new IllegalArgumentException("Cursor inválido"); }
        }
        UUID account=accounts.findActive(jwt.getClaimAsString("iss"),jwt.getSubject())
                .orElseThrow(AlertApplicationService.Forbidden::new).id();
        Instant asOf=clock.instant();
        var result=alerts.map(account,search,asOf,limit+1,before,beforeId);
        var records=result.items();
        boolean more=records.size()>limit;
        var selected=more ? records.subList(0,limit) : records;
        String next=null;
        if(more) {
            var last=selected.getLast();
            String cursor=identity+last.receivedAt()+"|"+last.id();
            next=Base64.getUrlEncoder().withoutPadding().encodeToString(cursor.getBytes(StandardCharsets.UTF_8));
        }
        var mapper=new AlertApplicationService(accounts,alerts,clock);
        return new AlertApplicationService.Page(selected.stream().map(alert -> mapper.viewAt(alert,account,asOf)).toList(),next,result.total());
    }
    private static String optional(String value) { return value==null ? "~" : value; }
}
