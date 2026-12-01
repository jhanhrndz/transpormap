package com.jhandev.transpormap.moderation;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.mockito.ArgumentMatchers.eq;

import com.jhandev.transpormap.identity.persistence.AccountRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;

class ModerationServiceTest {
    private static final String ISSUER = "https://identity.example.test";
    private static final UUID REPORTER = UUID.fromString("3af6d915-e52e-42e3-b98c-16f55c2a996f");
    private static final UUID MODERATOR = UUID.fromString("c035a491-b99c-40ba-9cd1-c272d0b3c77d");
    private static final UUID ALERT = UUID.fromString("c3a83f18-49ab-4750-bfc8-664ef540f3ed");
    private static final UUID REPORT = UUID.fromString("fe0e30af-f4bc-4bd6-a692-01543fd7fd39");
    private static final Instant NOW = Instant.parse("2026-11-23T12:00:00Z");

    @Test
    void authenticatedUserCanReportAnotherUsersAlert() throws Exception {
        var accounts = org.mockito.Mockito.mock(AccountRepository.class);
        var repository = org.mockito.Mockito.mock(ModerationRepository.class);
        var service = service(accounts, repository);
        when(accounts.findActive(ISSUER, REPORTER.toString())).thenReturn(Optional.of(
                new AccountRepository.Account(REPORTER, "Driver", "USER")));
        when(repository.findTarget(ModerationRules.TargetType.ALERT, ALERT)).thenReturn(Optional.of(
                new ModerationRules.Target(ModerationRules.TargetType.ALERT, ALERT, MODERATOR)));
        when(repository.saveReport(org.mockito.ArgumentMatchers.any())).thenReturn(
                new ModerationRepository.ReportReceipt(REPORT, true));

        var receipt = service.report(jwt(REPORTER), ModerationRules.TargetType.ALERT, ALERT, "Bloqueo ya retirado");

        assertEquals(REPORT, receipt.id());
        assertTrue(receipt.created());
        verify(repository).saveReport(org.mockito.ArgumentMatchers.argThat(report ->
                report.reporterId().equals(REPORTER) && report.reason().equals("Bloqueo ya retirado")
                        && report.createdAt().equals(NOW)));
    }

    @Test
    void ordinaryUserCannotReadModerationQueueOrMakeDecisions() throws Exception {
        var accounts = org.mockito.Mockito.mock(AccountRepository.class);
        var repository = org.mockito.Mockito.mock(ModerationRepository.class);
        var service = service(accounts, repository);
        when(accounts.findActive(ISSUER, REPORTER.toString())).thenReturn(Optional.of(
                new AccountRepository.Account(REPORTER, "Driver", "USER")));

        assertThrows(ModerationService.Forbidden.class, () -> service.openReports(jwt(REPORTER), 30));
        assertThrows(ModerationService.Forbidden.class, () -> service.decisions(jwt(REPORTER), 30));
        assertThrows(ModerationService.Forbidden.class, () -> service.decide(jwt(REPORTER),
                ModerationRules.TargetType.ALERT, ALERT, null, ModerationRules.Action.HIDE, "Contenido engañoso"));
        verifyNoInteractions(repository);
    }

    @Test
    void administratorCanReadLimitedDecisionHistory() throws Exception {
        var accounts = org.mockito.Mockito.mock(AccountRepository.class);
        var repository = org.mockito.Mockito.mock(ModerationRepository.class);
        var service = service(accounts, repository);
        when(accounts.findActive(ISSUER, MODERATOR.toString())).thenReturn(Optional.of(
                new AccountRepository.Account(MODERATOR, "Admin", "ADMIN")));
        when(repository.listDecisions(30)).thenReturn(java.util.List.of());

        assertTrue(service.decisions(jwt(MODERATOR), 30).isEmpty());
        verify(repository).listDecisions(30);
        assertThrows(IllegalArgumentException.class, () -> service.decisions(jwt(MODERATOR), 101));
    }

    @Test
    void administratorDecisionUsesPersistedRoleAndDelegatesAtomicAuditToRepository() throws Exception {
        var accounts = org.mockito.Mockito.mock(AccountRepository.class);
        var repository = org.mockito.Mockito.mock(ModerationRepository.class);
        var service = service(accounts, repository);
        when(accounts.findActive(ISSUER, MODERATOR.toString())).thenReturn(Optional.of(
                new AccountRepository.Account(MODERATOR, "Admin", "ADMIN")));
        var target = new ModerationRules.Target(ModerationRules.TargetType.ALERT, ALERT, REPORTER);
        when(repository.findTarget(ModerationRules.TargetType.ALERT, ALERT)).thenReturn(Optional.of(target));
        when(repository.findOpenReport(REPORT)).thenReturn(Optional.of(new ModerationRepository.ReportRecord(
                REPORT, REPORTER, target, "Cierre falso", NOW)));

        service.decide(jwt(MODERATOR), ModerationRules.TargetType.ALERT, ALERT, REPORT,
                ModerationRules.Action.HIDE, "Verificado por moderación");

        verify(repository).recordDecision(eq(REPORT), org.mockito.ArgumentMatchers.argThat(decision ->
                decision.moderatorId().equals(MODERATOR) && decision.action() == ModerationRules.Action.HIDE
                        && decision.createdAt().equals(NOW)));
    }

    @Test
    void administratorCanSuspendTheAuthorOfAReportedAlert() throws Exception {
        var accounts = org.mockito.Mockito.mock(AccountRepository.class);
        var repository = org.mockito.Mockito.mock(ModerationRepository.class);
        var service = service(accounts, repository);
        when(accounts.findActive(ISSUER, MODERATOR.toString())).thenReturn(Optional.of(
                new AccountRepository.Account(MODERATOR, "Admin", "ADMIN")));
        var alertTarget = new ModerationRules.Target(ModerationRules.TargetType.ALERT, ALERT, REPORTER);
        var accountTarget = new ModerationRules.Target(ModerationRules.TargetType.ACCOUNT, REPORTER, REPORTER);
        when(repository.findTarget(ModerationRules.TargetType.ACCOUNT, REPORTER)).thenReturn(Optional.of(accountTarget));
        when(repository.findOpenReport(REPORT)).thenReturn(Optional.of(new ModerationRepository.ReportRecord(
                REPORT, MODERATOR, alertTarget, "Abuso", NOW)));

        service.decide(jwt(MODERATOR), ModerationRules.TargetType.ACCOUNT, REPORTER, REPORT,
                ModerationRules.Action.SUSPEND, "Abuso confirmado");

        verify(repository).recordDecision(eq(REPORT), org.mockito.ArgumentMatchers.argThat(decision ->
                decision.target().equals(accountTarget) && decision.action() == ModerationRules.Action.SUSPEND));
    }

    @Test
    void accountWithoutActiveProvisioningCannotOpenAdminQueue() throws Exception {
        var accounts = org.mockito.Mockito.mock(AccountRepository.class);
        var repository = org.mockito.Mockito.mock(ModerationRepository.class);
        var service = service(accounts, repository);
        when(accounts.findActive(ISSUER, REPORTER.toString())).thenReturn(Optional.empty());

        assertThrows(ModerationService.Forbidden.class, () -> service.openReports(jwt(REPORTER), 30));
        verifyNoInteractions(repository);
    }

    private static ModerationService service(AccountRepository accounts, ModerationRepository repository) {
        return new ModerationService(accounts, repository, Clock.fixed(NOW, ZoneOffset.UTC));
    }

    private static Jwt jwt(UUID subject) {
        return Jwt.withTokenValue("synthetic").header("alg", "none").claim("iss", ISSUER)
                .subject(subject.toString()).build();
    }
}
