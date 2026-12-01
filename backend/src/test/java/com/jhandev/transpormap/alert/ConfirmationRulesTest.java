package com.jhandev.transpormap.alert;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class ConfirmationRulesTest {
    private static final UUID AUTHOR = UUID.fromString("b83bdbd4-a155-472a-8d43-e0e8add98d74");
    private static final UUID VOTER = UUID.fromString("a432e5e8-0d9b-4172-9947-a643eae4cc2a");
    private static final Instant NOW = Instant.parse("2026-01-01T12:00:00Z");
    private static final Instant EXPIRES = NOW.plusSeconds(600);
    private static final ConfirmationRules.Confirmation PREVIOUS =
            new ConfirmationRules.Confirmation(ConfirmationRules.Choice.STILL_ACTIVE, NOW.minusSeconds(50));

    @Test
    void createsOrChangesVoteWithCurrentTimestamp() {
        var created = ConfirmationRules.change(AUTHOR, VOTER, EXPIRES, null, null, null,
                ConfirmationRules.Choice.STILL_ACTIVE, NOW);
        assertEquals(new ConfirmationRules.Confirmation(ConfirmationRules.Choice.STILL_ACTIVE, NOW), created);
        var changed = ConfirmationRules.change(AUTHOR, VOTER, EXPIRES, null, null, PREVIOUS,
                ConfirmationRules.Choice.NO_LONGER_ACTIVE, NOW);
        assertEquals(new ConfirmationRules.Confirmation(ConfirmationRules.Choice.NO_LONGER_ACTIVE, NOW), changed);
    }

    @Test
    void identicalVoteDoesNotChangeTimestamp() {
        assertEquals(PREVIOUS, ConfirmationRules.change(AUTHOR, VOTER, EXPIRES, null, null, PREVIOUS,
                ConfirmationRules.Choice.STILL_ACTIVE, NOW));
        assertEquals(PREVIOUS, ConfirmationRules.change(AUTHOR, VOTER, NOW, NOW, null, PREVIOUS,
                ConfirmationRules.Choice.STILL_ACTIVE, NOW));
    }

    @Test
    void authorCannotCreateOrChangeOwnConfirmation() {
        assertThrows(IllegalArgumentException.class, () -> ConfirmationRules.change(AUTHOR, AUTHOR,
                EXPIRES, null, null, null, ConfirmationRules.Choice.STILL_ACTIVE, NOW));
    }

    @Test
    void cannotCreateOrModifyOnClosedRemovedOrExpiredAlert() {
        for (Instant[] status : new Instant[][] {{EXPIRES, NOW, null}, {EXPIRES, null, NOW}, {NOW, null, null}}) {
            assertThrows(IllegalArgumentException.class, () -> ConfirmationRules.change(AUTHOR, VOTER,
                    status[0], status[1], status[2], null, ConfirmationRules.Choice.STILL_ACTIVE, NOW));
            assertThrows(IllegalArgumentException.class, () -> ConfirmationRules.change(AUTHOR, VOTER,
                    status[0], status[1], status[2], PREVIOUS, ConfirmationRules.Choice.NO_LONGER_ACTIVE, NOW));
        }
    }

    @Test
    void canWithdrawPreviousVoteAfterClosureOrExpiry() {
        assertNull(ConfirmationRules.change(AUTHOR, VOTER, NOW, NOW, null, PREVIOUS, null, NOW));
        assertNull(ConfirmationRules.change(AUTHOR, VOTER, NOW, null, NOW, PREVIOUS, null, NOW));
    }
}
