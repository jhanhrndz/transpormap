package com.jhandev.transpormap.alert.api;

import com.jhandev.transpormap.alert.CreateAlertCommand;
import com.jhandev.transpormap.alert.ColombiaCoverage;
import com.jhandev.transpormap.alert.GeoPoint;
import com.jhandev.transpormap.alert.AlertSearch;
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
            boolean isAuthor, MyConfirmation myConfirmation, String placeReference, boolean hidden) {}
    public record Page(List<View> items, String nextCursor, long total) {
        public Page(List<View> items, String nextCursor) { this(items, nextCursor, items.size()); }
    }
    public record Created(View alert, boolean created) {}
    public record Reputation(long confirmedAlerts) {}
    private record Boundary(Instant time, UUID id) {
        private static final Boundary FIRST = new Boundary(null, null);
    }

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
        return list(jwt,limit,cursor,category,severity,null);
    }
    public Page list(Jwt jwt,int limit,String cursor,String category,String severity,String status) throws SQLException {
        if (limit < 1 || limit > 100) throw new IllegalArgumentException("Límite inválido");
        var search = new AlertSearch(AlertSearch.WORLD,null,null,category,severity,status);
        String identity=optional(category)+"|"+optional(severity)+"|"+optional(status)+"|";
        var boundary = decodeBoundary(cursor, identity);
        UUID accountId=account(jwt);
        Instant now=clock.instant();
        var result=alerts.map(accountId,search,now,limit+1,boundary.time(),boundary.id());
        return page(result, accountId, now, limit, identity);
    }

    public Page listOwn(Jwt jwt, int limit, String cursor) throws SQLException {
        if (limit < 1 || limit > 100) throw new IllegalArgumentException("Límite inválido");
        UUID accountId = account(jwt);
        String identity = "mine|" + accountId + "|";
        var boundary = decodeBoundary(cursor, identity);
        var result = alerts.listOwn(accountId, limit + 1, boundary.time(), boundary.id());
        return page(result, accountId, clock.instant(), limit, identity);
    }

    private static Boundary decodeBoundary(String cursor, String identity) {
        if (cursor == null) return Boundary.FIRST;
        try {
            if (cursor.length() > 200) throw new IllegalArgumentException();
            String decoded = new String(Base64.getUrlDecoder().decode(cursor), StandardCharsets.UTF_8);
            if (!decoded.startsWith(identity)) throw new IllegalArgumentException();
            String[] fields = decoded.substring(identity.length()).split("\\|", -1);
            if (fields.length != 2) throw new IllegalArgumentException();
            return new Boundary(Instant.parse(fields[0]), UUID.fromString(fields[1]));
        } catch (IllegalArgumentException | DateTimeParseException e) {
            throw new IllegalArgumentException("Cursor inválido", e);
        }
    }

    private Page page(AlertRepository.MapResult result, UUID accountId, Instant now, int limit, String identity) {
        var records=result.items();
        boolean more=records.size()>limit;
        var visible=more ? records.subList(0,limit) : records;
        String next=null;
        if (more) {
            var last=visible.getLast();
            next=Base64.getUrlEncoder().withoutPadding().encodeToString(
                    (identity+last.receivedAt()+"|"+last.id()).getBytes(StandardCharsets.UTF_8));
        }
        return new Page(visible.stream().map(alert -> viewAt(alert,accountId,now)).toList(),next,result.total());
    }
    private static String optional(String value) { return value==null ? "~" : value; }
    public View find(Jwt jwt,UUID id) throws SQLException {
        UUID accountId=account(jwt);
        return view(alerts.findVisible(accountId,id).orElseThrow(NotFound::new),accountId);
    }
    public View close(Jwt jwt, UUID id) throws SQLException {
        UUID actor = account(jwt);
        return view(alerts.close(actor, id).orElseThrow(NotFound::new), actor);
    }

    public Reputation reputation(Jwt jwt) throws SQLException {
        return new Reputation(alerts.countConfirmedOwnAlerts(account(jwt)));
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
                a.expiresAt(),status,a.photoStatus(),a.stillActiveCount(),a.noLongerActiveCount(),a.latestConfirmationAt(),a.closureReason(),
                accountId.equals(a.authorId()),a.myConfirmation()==null ? null : new MyConfirmation(a.myConfirmation(),a.myConfirmationAt()),
                a.placeReference(), a.hidden());
    }
}
