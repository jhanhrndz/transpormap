package com.jhandev.transpormap.alert.api;

import com.jhandev.transpormap.alert.GeoPoint;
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
        int radius=query.radiusMeters()==null ? 20000 : query.radiusMeters();
        int limit=query.limit()==null ? 25 : query.limit();
        if(radius<1 || radius>100000 || limit<1 || limit>100
                || (query.status()!=null && !query.status().equals("active"))) {
            throw new IllegalArgumentException("Filtro de cercanía no disponible o inválido");
        }
        if(query.category()!=null) AlertCategoryMapper.fromApi(query.category());
        if(query.severity()!=null) AlertFieldMapper.severity(query.severity());
        Instant before=null;UUID beforeId=null;
        if(query.cursor()!=null) {
            try {
                if(query.cursor().length()>200) throw new IllegalArgumentException();
                String[] fields=new String(Base64.getUrlDecoder().decode(query.cursor()),StandardCharsets.UTF_8).split("\\|",-1);
                if(fields.length!=7 || !fields[0].equals(Double.toString(query.center().latitude()))
                        || !fields[1].equals(Double.toString(query.center().longitude()))
                        || !fields[2].equals(Integer.toString(radius))
                        || !fields[3].equals(query.category()==null ? "~" : query.category())
                        || !fields[4].equals(query.severity()==null ? "~" : query.severity())) throw new IllegalArgumentException();
                before=Instant.parse(fields[5]);beforeId=UUID.fromString(fields[6]);
            } catch(RuntimeException e) { throw new IllegalArgumentException("Cursor inválido"); }
        }
        UUID account=accounts.findActive(jwt.getClaimAsString("iss"),jwt.getSubject())
                .orElseThrow(AlertApplicationService.Forbidden::new).id();
        Instant asOf=clock.instant();
        var records=query.category()==null && query.severity()==null
                ? alerts.nearby(account,query.center(),radius,asOf,limit+1,before,beforeId)
                : alerts.nearby(account,query.center(),radius,asOf,limit+1,before,beforeId,query.category(),query.severity());
        boolean more=records.size()>limit;
        var selected=more ? records.subList(0,limit) : records;
        String next=null;
        if(more) {
            var last=selected.getLast();
            String cursor=query.center().latitude()+"|"+query.center().longitude()+"|"+radius+"|"
                    +(query.category()==null ? "~" : query.category())+"|"+(query.severity()==null ? "~" : query.severity())
                    +"|"+last.receivedAt()+"|"+last.id();
            next=Base64.getUrlEncoder().withoutPadding().encodeToString(cursor.getBytes(StandardCharsets.UTF_8));
        }
        var mapper=new AlertApplicationService(accounts,alerts,clock);
        return new AlertApplicationService.Page(selected.stream().map(alert -> mapper.viewAt(alert,account,asOf)).toList(),next);
    }
}
