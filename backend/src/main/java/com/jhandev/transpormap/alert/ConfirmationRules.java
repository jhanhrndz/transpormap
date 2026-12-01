package com.jhandev.transpormap.alert;

import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

public final class ConfirmationRules {
    public enum Choice { STILL_ACTIVE, NO_LONGER_ACTIVE }

    public record Confirmation(Choice choice, Instant confirmedAt) {
        public Confirmation {
            Objects.requireNonNull(choice, "choice");
            Objects.requireNonNull(confirmedAt, "confirmedAt");
        }
    }

    private ConfirmationRules() {}

    public static Confirmation change(UUID author, UUID voter, Instant expiresAt,
            Instant closedAt, Instant removedAt, Confirmation previous, Choice requested, Instant now) {
        Objects.requireNonNull(author, "author");
        Objects.requireNonNull(voter, "voter");
        Objects.requireNonNull(expiresAt, "expiresAt");
        Objects.requireNonNull(now, "now");
        if (requested == null) return null;
        if (author.equals(voter)) throw new IllegalArgumentException("El autor no puede confirmar su alerta.");
        if (previous != null && previous.choice() == requested) return previous;
        if (closedAt != null || removedAt != null || !now.isBefore(expiresAt)) {
            throw new IllegalArgumentException("La alerta no acepta nuevas confirmaciones.");
        }
        return new Confirmation(requested, now);
    }
}
