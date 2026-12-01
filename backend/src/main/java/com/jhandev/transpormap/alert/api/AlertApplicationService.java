package com.jhandev.transpormap.alert.api;

import com.jhandev.transpormap.alert.CreateAlertCommand;
import com.jhandev.transpormap.alert.ColombiaCoverage;
import com.jhandev.transpormap.alert.GeoPoint;
import com.jhandev.transpormap.alert.persistence.AlertRepository;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.UUID;
import java.util.Base64;
import java.nio.charset.StandardCharsets;
import org.springframework.security.oauth2.jwt.Jwt;

public final class AlertApplicationService {
    private final AccountRepository accounts;
    private final AlertRepository alerts;
    private final Clock clock;
    public static final class Forbidden extends RuntimeException {}
    public static final class NotFound extends RuntimeException {}
    public record MyConfirmation(String value,Instant updatedAt) {}
    public record View(UUID id, String title, String description, String category, String impact, String severity,
            GeoPoint location, Instant observedAt, String roadName, GeoPoint segmentStart, GeoPoint segmentEnd,
            String authorAlias, Instant receivedAt, Instant expiresAt, String status, String photoStatus,
            long stillActiveCount, long noLongerActiveCount, Instant latestConfirmationAt, String closureReason,
            boolean isAuthor, MyConfirmation myConfirmation, String placeReference) {}
    public record Page(List<View> items, String nextCursor) {}
    public record Created(View alert, boolean created) {}

    public AlertApplicationService(AccountRepository accounts, AlertRepository alerts, Clock clock) {
        this.accounts=accounts; this.alerts=alerts; this.clock=clock;
    }
    private UUID account(Jwt jwt) throws SQLException {
        return accounts.findActive(jwt.getClaimAsString("iss"),jwt.getSubject()).orElseThrow(Forbidden::new).id();
    }
    public Page list(Jwt jwt,int limit) throws SQLException {
        return list(jwt,limit,null);
    }
    public Page list(Jwt jwt,int limit,String cursor) throws SQLException {
        return list(jwt,limit,cursor,null,null);
    }
    public Page list(Jwt jwt,int limit,String cursor,String category,String severity) throws SQLException {
        if (limit < 1 || limit > 100) throw new IllegalArgumentException("Límite inválido");
        if (category!=null) AlertCategoryMapper.fromApi(category);
        if (severity!=null) AlertFieldMapper.severity(severity);
        Instant before=null; UUID beforeId=null;
        if (cursor != null) {
            try {
                if (cursor.length()>200) throw new IllegalArgumentException();
                String decoded=new String(Base64.getUrlDecoder().decode(cursor),StandardCharsets.UTF_8);
                String[] fields=decoded.split("\\|",-1);
                if (fields.length != 4 || !fields[0].equals(category==null ? "~" : category)
                        || !fields[1].equals(severity==null ? "~" : severity)) throw new IllegalArgumentException();
                before=Instant.parse(fields[2]); beforeId=UUID.fromString(fields[3]);
            } catch (RuntimeException e) { throw new IllegalArgumentException("Cursor inválido"); }
        }
        UUID accountId=account(jwt);
        var records=category==null && severity==null ? alerts.listVisible(accountId,limit+1,before,beforeId)
                : alerts.listVisible(accountId,limit+1,before,beforeId,category,severity);
        boolean more=records.size()>limit;
        var visible=more ? records.subList(0,limit) : records;
        String next=null;
        if (more) {
            var last=visible.getLast();
            next=Base64.getUrlEncoder().withoutPadding().encodeToString(
                    ((category==null ? "~" : category)+"|"+(severity==null ? "~" : severity)+"|"+last.receivedAt()+"|"+last.id()).getBytes(StandardCharsets.UTF_8));
        }
        return new Page(visible.stream().map(alert -> view(alert,accountId)).toList(),next);
    }
    public View find(Jwt jwt,UUID id) throws SQLException {
        UUID accountId=account(jwt);
        return view(alerts.findVisible(accountId,id).orElseThrow(NotFound::new),accountId);
    }
    public Created create(Jwt jwt,String key,CreateAlertRequest request) throws SQLException {
        UUID owner=account(jwt);
        Instant observed;
        try { observed=OffsetDateTime.parse(request.observedAt()).toInstant(); }
        catch (DateTimeParseException e) { throw new IllegalArgumentException("Hora de observación inválida"); }
        GeoPoint location = request.location().toDomain();
        ColombiaCoverage.requireCovered(location);
        var command=new CreateAlertCommand(request.clientReportId(),request.title(),request.description(),
                AlertCategoryMapper.fromApi(request.category()),AlertFieldMapper.roadImpact(request.impact()),
                AlertFieldMapper.severity(request.severity()),location,observed,
                AlertFieldMapper.photoIntent(request.photoIntent()),request.roadName(),
                request.segmentStart()==null?null:request.segmentStart().toDomain(),
                request.segmentEnd()==null?null:request.segmentEnd().toDomain(), request.placeReference());
        var result=alerts.create(owner,key,command,clock.instant());
        var record=alerts.findVisible(owner,result.id()).orElseThrow(Forbidden::new);
        return new Created(view(record,owner),result.created());
    }
    View view(AlertRepository.VisibleAlert a,UUID accountId) {
        return viewAt(a,accountId,clock.instant());
    }
    View viewAt(AlertRepository.VisibleAlert a,UUID accountId,Instant asOf) {
        String status=a.closedAt()!=null ? "closed" : !asOf.isBefore(a.expiresAt()) ? "expired" : "active";
        return new View(a.id(),a.title(),a.description(),a.category(),a.impact(),a.severity(),a.location(),
                a.observedAt(),a.roadName(),a.segmentStart(),a.segmentEnd(),a.authorAlias(),a.receivedAt(),
                a.expiresAt(),status,a.photoStatus(),a.stillActiveCount(),a.noLongerActiveCount(),a.latestConfirmationAt(),null,
                accountId.equals(a.authorId()),a.myConfirmation()==null ? null : new MyConfirmation(a.myConfirmation(),a.myConfirmationAt()),
                a.placeReference());
    }
}
