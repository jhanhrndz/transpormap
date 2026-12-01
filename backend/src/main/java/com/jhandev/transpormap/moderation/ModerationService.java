package com.jhandev.transpormap.moderation;

import com.jhandev.transpormap.identity.persistence.AccountRepository;
import com.jhandev.transpormap.moderation.ModerationRules.Action;
import com.jhandev.transpormap.moderation.ModerationRules.TargetType;
import java.nio.charset.StandardCharsets;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.function.Function;
import org.springframework.security.oauth2.jwt.Jwt;

public final class ModerationService {
    public static final int MAX_QUEUE_CURSOR_LENGTH = 800;
    private static final int MAX_REPORTS_PER_PAGE = 100;

    public static final class Forbidden extends RuntimeException {}
    public static final class NotFound extends RuntimeException {}
    public record QueuePage(List<ModerationRepository.QueueReport> items, String nextCursor, long total) {}
    public record QueueDetail(ModerationRepository.QueueRow row, ModerationRepository.Resolution decision,
            List<Action> allowedActions) {}
    public record RegistryPage<T>(List<T> items, String nextCursor, long total) {}
    private record Cursor(Instant createdAt, UUID id) {}
    @FunctionalInterface
    private interface RegistryQuery<T> {
        ModerationRepository.RegistryResult<T> query(String search, Instant before, UUID beforeId, int limit);
    }

    private final AccountRepository accounts;
    private final ModerationRepository moderation;
    private final Clock clock;

    public ModerationService(AccountRepository accounts, ModerationRepository moderation, Clock clock) {
        this.accounts = accounts;
        this.moderation = moderation;
        this.clock = clock;
    }

    public ModerationRepository.ReportReceipt report(Jwt jwt, ModerationRules.TargetType type,
            UUID targetId, String reason) throws SQLException {
        var reporter = activeAccount(jwt);
        var target = moderation.findTarget(type, targetId).orElseThrow(NotFound::new);
        return moderation.saveReport(ModerationRules.report(reporter.id(), target, reason, clock.instant()));
    }

    public List<ModerationRepository.ReportRecord> openReports(Jwt jwt, int limit) throws SQLException {
        requireAdministrator(activeAccount(jwt));
        if (limit < 1 || limit > MAX_REPORTS_PER_PAGE) throw new IllegalArgumentException("Límite inválido");
        return moderation.listOpenReports(limit);
    }

    public QueuePage queue(Jwt jwt, String state, String rawSearch, String cursor, int limit) throws SQLException {
        requireAdministrator(activeAccount(jwt));
        boolean resolved = switch (state) {
            case "open" -> false;
            case "resolved" -> true;
            default -> throw new IllegalArgumentException("Estado de cola inválido");
        };
        if (limit < 1 || limit > MAX_REPORTS_PER_PAGE) throw new IllegalArgumentException("Límite inválido");
        String search = normalizeSearch(rawSearch);
        String scope = state + "|" + encode(search) + "|";
        Cursor boundary = cursor == null ? null : decodeCursor(cursor, scope);
        var result = moderation.listQueue(resolved, search,
                boundary == null ? null : boundary.createdAt(), boundary == null ? null : boundary.id(), limit + 1);
        if (result.items().size() <= limit) return new QueuePage(result.items(), null, result.total());
        var items = List.copyOf(result.items().subList(0, limit));
        var last = items.getLast();
        return new QueuePage(items, encode(scope + last.createdAt() + "|" + last.id()), result.total());
    }

    public QueueDetail reportDetail(Jwt jwt, UUID id) throws SQLException {
        requireAdministrator(activeAccount(jwt));
        var row = moderation.findQueueReport(id).orElseThrow(NotFound::new);
        var decision = moderation.findResolution(id).orElse(null);
        var actions = new ArrayList<Action>();
        if (decision == null && "open".equals(row.report().status()) && row.targetPresent()) {
            if (row.report().target().type() == TargetType.ALERT && !row.hidden()) actions.add(Action.HIDE);
            var owner = row.owner();
            if (owner != null && "USER".equals(owner.role()) && "ACTIVE".equals(owner.state())) actions.add(Action.SUSPEND);
            actions.add(Action.DISMISS);
        }
        return new QueueDetail(row, decision, List.copyOf(actions));
    }

    public List<ModerationRepository.DecisionRecord> decisions(Jwt jwt, int limit) throws SQLException {
        requireAdministrator(activeAccount(jwt));
        if (limit < 1 || limit > MAX_REPORTS_PER_PAGE) throw new IllegalArgumentException("Límite inválido");
        return moderation.listDecisions(limit);
    }

    public RegistryPage<ModerationRepository.HiddenAlert> hiddenAlerts(Jwt jwt, String search, String cursor, int limit)
            throws SQLException {
        requireAdministrator(activeAccount(jwt));
        return registry("hidden-alerts", search, cursor, limit, moderation::listHiddenAlerts,
                ModerationRepository.HiddenAlert::hiddenAt, ModerationRepository.HiddenAlert::id);
    }

    public RegistryPage<ModerationRepository.SuspendedAccount> suspendedAccounts(Jwt jwt, String search, String cursor,
            int limit) throws SQLException {
        requireAdministrator(activeAccount(jwt));
        return registry("suspended-accounts", search, cursor, limit, moderation::listSuspendedAccounts,
                ModerationRepository.SuspendedAccount::suspendedAt, ModerationRepository.SuspendedAccount::id);
    }

    public RegistryPage<ModerationRepository.HistoryEntry> history(Jwt jwt, String search, String cursor, int limit)
            throws SQLException {
        requireAdministrator(activeAccount(jwt));
        return registry("decisions", search, cursor, limit, moderation::listHistory,
                ModerationRepository.HistoryEntry::createdAt, ModerationRepository.HistoryEntry::id);
    }

    public ModerationRepository.Indicators indicators(Jwt jwt) throws SQLException {
        requireAdministrator(activeAccount(jwt));
        return moderation.indicators();
    }

    public void reverse(Jwt jwt, UUID originalDecisionId, String reason) throws SQLException {
        var moderator = activeAccount(jwt);
        requireAdministrator(moderator);
        moderation.reverseDecision(moderator.id(), originalDecisionId, reason, clock.instant());
    }

    private static <T> RegistryPage<T> registry(String name, String rawSearch, String cursor, int limit,
            RegistryQuery<T> query, Function<T, Instant> time, Function<T, UUID> id) {
        if (limit < 1 || limit > MAX_REPORTS_PER_PAGE) throw new IllegalArgumentException("Límite inválido");
        String search = normalizeSearch(rawSearch);
        String scope = name + "|" + encode(search) + "|";
        Cursor boundary = cursor == null ? null : decodeCursor(cursor, scope);
        var result = query.query(search, boundary == null ? null : boundary.createdAt(),
                boundary == null ? null : boundary.id(), limit + 1);
        if (result.items().size() <= limit) return new RegistryPage<>(result.items(), null, result.total());
        var items = List.copyOf(result.items().subList(0, limit));
        var last = items.getLast();
        Instant cutoff = time.apply(last);
        if (cutoff == null) cutoff = Instant.EPOCH;
        return new RegistryPage<>(items, encode(scope + cutoff + "|" + id.apply(last)), result.total());
    }

    private static String normalizeSearch(String rawSearch) {
        String search = rawSearch == null ? "" : rawSearch.strip().toLowerCase(Locale.ROOT);
        if (search.length() > 120) throw new IllegalArgumentException("Búsqueda demasiado larga");
        return search;
    }

    public void decide(Jwt jwt, ModerationRules.TargetType type, UUID targetId, UUID reportId,
            ModerationRules.Action action, String reason) throws SQLException {
        var moderator = activeAccount(jwt);
        requireAdministrator(moderator);
        if (action == Action.DISMISS && reportId == null) throw new IllegalArgumentException("El descarte requiere un reporte");
        var target = moderation.findTarget(type, targetId).orElseThrow(NotFound::new);
        var decision = ModerationRules.decide(moderator.id(), moderator.role(), target, action,
                reason, clock.instant());
        moderation.recordDecision(reportId, decision);
    }

    private static Cursor decodeCursor(String cursor, String scope) {
        try {
            if (cursor.length() > MAX_QUEUE_CURSOR_LENGTH) throw new IllegalArgumentException();
            String value = new String(Base64.getUrlDecoder().decode(cursor), StandardCharsets.UTF_8);
            if (!value.startsWith(scope)) throw new IllegalArgumentException();
            String[] fields = value.substring(scope.length()).split("\\|", -1);
            if (fields.length != 2) throw new IllegalArgumentException();
            return new Cursor(Instant.parse(fields[0]), UUID.fromString(fields[1]));
        } catch (RuntimeException exception) {
            throw new IllegalArgumentException("Cursor inválido");
        }
    }

    private static String encode(String value) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(value.getBytes(StandardCharsets.UTF_8));
    }

    private AccountRepository.Account activeAccount(Jwt jwt) throws SQLException {
        if (jwt == null || jwt.getClaimAsString("iss") == null || jwt.getSubject() == null) throw new Forbidden();
        return accounts.findActive(jwt.getClaimAsString("iss"), jwt.getSubject()).orElseThrow(Forbidden::new);
    }

    private static void requireAdministrator(AccountRepository.Account account) {
        if (!"ADMIN".equals(account.role())) throw new Forbidden();
    }
}
