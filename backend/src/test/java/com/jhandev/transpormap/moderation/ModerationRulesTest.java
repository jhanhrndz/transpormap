package com.jhandev.transpormap.moderation;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Instant;
import java.util.UUID;
import java.lang.reflect.Modifier;
import java.util.Arrays;
import org.junit.jupiter.api.Test;

class ModerationRulesTest {
    private static final UUID DRIVER = UUID.fromString("6eb8dc60-1977-4861-96e8-b750a4972d81");
    private static final UUID MODERATOR = UUID.fromString("7589468c-1cba-4d01-9754-7696ba79c202");
    private static final UUID ALERT = UUID.fromString("c41e3a3b-45e3-4479-9462-4d1fbe5d66aa");
    private static final Instant NOW = Instant.parse("2026-11-23T12:00:00Z");

    @Test
    void reportAndDecisionCannotBeCreatedThroughPublicConstructors() {
        assertEquals(0, Arrays.stream(ModerationRules.AbuseReport.class.getConstructors()).count());
        assertEquals(0, Arrays.stream(ModerationRules.Decision.class.getConstructors()).count());
        assertTrue(Modifier.isFinal(ModerationRules.AbuseReport.class.getModifiers()));
        assertTrue(Modifier.isFinal(ModerationRules.Decision.class.getModifiers()));
    }

    @Test
    void refusesReportsAgainstTheReportersOwnContent() {
        var ownAlert = new ModerationRules.Target(ModerationRules.TargetType.ALERT, ALERT, DRIVER);

        assertThrows(IllegalArgumentException.class,
                () -> ModerationRules.report(DRIVER, ownAlert, "Contenido incorrecto", NOW));
    }

    @Test
    void storesAReasonForReviewAndRejectsAnOversizedReason() {
        var target = new ModerationRules.Target(ModerationRules.TargetType.ALERT, ALERT, DRIVER);

        var report = ModerationRules.report(MODERATOR, target, "  Riesgo no descrito  ", NOW);

        assertEquals(MODERATOR, report.reporterId());
        assertEquals("Riesgo no descrito", report.reason());
        assertEquals(NOW, report.createdAt());
        assertThrows(IllegalArgumentException.class,
                () -> ModerationRules.report(MODERATOR, target, "x".repeat(501), NOW));
    }

    @Test
    void requiresAnActiveModeratorRoleAndAReasonForAdministrativeActions() {
        var target = new ModerationRules.Target(ModerationRules.TargetType.ALERT, ALERT, DRIVER);

        assertThrows(SecurityException.class, () -> ModerationRules.decide(MODERATOR, "USER", target,
                ModerationRules.Action.HIDE, "Incumple las reglas", NOW));
        assertThrows(IllegalArgumentException.class, () -> ModerationRules.decide(MODERATOR, "ADMIN", target,
                ModerationRules.Action.HIDE, " ", NOW));
    }

    @Test
    void createsAnAuditableDecisionWithoutChangingRoadLifecycleFields() {
        var target = new ModerationRules.Target(ModerationRules.TargetType.ALERT, ALERT, DRIVER);

        var decision = ModerationRules.decide(MODERATOR, "ADMIN", target,
                ModerationRules.Action.HIDE, "Contenido requiere revisión", NOW);

        assertEquals(MODERATOR, decision.moderatorId());
        assertEquals(target, decision.target());
        assertEquals(ModerationRules.Action.HIDE, decision.action());
        assertEquals("Contenido requiere revisión", decision.reason());
        assertEquals(NOW, decision.createdAt());
    }

    @Test
    void restrictsActionsToTheirModerationTargetType() {
        var alertTarget = new ModerationRules.Target(ModerationRules.TargetType.ALERT, ALERT, DRIVER);
        var accountTarget = new ModerationRules.Target(ModerationRules.TargetType.ACCOUNT, DRIVER, DRIVER);

        assertThrows(IllegalArgumentException.class, () -> ModerationRules.decide(MODERATOR, "ADMIN", alertTarget,
                ModerationRules.Action.SUSPEND, "Revisión de cuenta", NOW));
        assertThrows(IllegalArgumentException.class, () -> ModerationRules.decide(MODERATOR, "ADMIN", accountTarget,
                ModerationRules.Action.HIDE, "Revisión de alerta", NOW));
    }
}
