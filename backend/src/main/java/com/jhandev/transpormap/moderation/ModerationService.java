package com.jhandev.transpormap.moderation;

import com.jhandev.transpormap.identity.persistence.AccountRepository;
import java.sql.SQLException;
import java.time.Clock;
import java.util.List;
import java.util.UUID;
import org.springframework.security.oauth2.jwt.Jwt;

public final class ModerationService {
    private static final int MAX_REPORTS_PER_PAGE = 100;

    public static final class Forbidden extends RuntimeException {}
    public static final class NotFound extends RuntimeException {}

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

    public List<ModerationRepository.DecisionRecord> decisions(Jwt jwt, int limit) throws SQLException {
        requireAdministrator(activeAccount(jwt));
        if (limit < 1 || limit > MAX_REPORTS_PER_PAGE) throw new IllegalArgumentException("Límite inválido");
        return moderation.listDecisions(limit);
    }

    public void decide(Jwt jwt, ModerationRules.TargetType type, UUID targetId, UUID reportId,
            ModerationRules.Action action, String reason) throws SQLException {
        var moderator = activeAccount(jwt);
        requireAdministrator(moderator);
        var target = moderation.findTarget(type, targetId).orElseThrow(NotFound::new);
        if (reportId != null) {
            var report = moderation.findOpenReport(reportId).orElseThrow(NotFound::new);
            if (!decisionMatchesReport(report.target(), target, action)) throw new NotFound();
        }
        var decision = ModerationRules.decide(moderator.id(), moderator.role(), target, action,
                reason, clock.instant());
        moderation.recordDecision(reportId, decision);
    }

    public ModerationRepository.PurgeResult purgeResolvedBefore(java.time.Instant cutoff) throws SQLException {
        return moderation.purgeResolvedBefore(cutoff);
    }

    private AccountRepository.Account activeAccount(Jwt jwt) throws SQLException {
        if (jwt == null || jwt.getClaimAsString("iss") == null || jwt.getSubject() == null) throw new Forbidden();
        return accounts.findActive(jwt.getClaimAsString("iss"), jwt.getSubject()).orElseThrow(Forbidden::new);
    }

    private static void requireAdministrator(AccountRepository.Account account) {
        if (!"ADMIN".equals(account.role())) throw new Forbidden();
    }

    private static boolean decisionMatchesReport(ModerationRules.Target reportTarget,
            ModerationRules.Target decisionTarget, ModerationRules.Action action) {
        return reportTarget.equals(decisionTarget) || (action == ModerationRules.Action.SUSPEND
                && reportTarget.type() == ModerationRules.TargetType.ALERT
                && decisionTarget.type() == ModerationRules.TargetType.ACCOUNT
                && reportTarget.ownerId().equals(decisionTarget.id()));
    }
}
