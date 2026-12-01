package com.jhandev.transpormap.moderation;

import java.time.Instant;
import java.util.Locale;
import java.util.Objects;
import java.util.UUID;

/** Pure moderation policy. Persistence and caller authorization remain service responsibilities. */
public final class ModerationRules {
    public enum TargetType { ALERT, ACCOUNT }
    public enum Action {
        HIDE, RESTORE, SUSPEND, REACTIVATE, DISMISS;

        public Action inverse() {
            return switch (this) {
                case HIDE -> RESTORE;
                case RESTORE -> HIDE;
                case SUSPEND -> REACTIVATE;
                case REACTIVATE -> SUSPEND;
                case DISMISS -> null;
            };
        }
    }

    public record Target(TargetType type, UUID id, UUID ownerId) {
        public Target {
            Objects.requireNonNull(type, "type");
            Objects.requireNonNull(id, "id");
            Objects.requireNonNull(ownerId, "ownerId");
            if (type == TargetType.ACCOUNT && !id.equals(ownerId)) {
                throw new IllegalArgumentException("La cuenta objetivo debe coincidir con su propietario.");
            }
        }
    }

    public static final class AbuseReport {
        private final UUID reporterId;
        private final Target target;
        private final String reason;
        private final Instant createdAt;

        private AbuseReport(UUID reporterId, Target target, String reason, Instant createdAt) {
            this.reporterId = Objects.requireNonNull(reporterId, "reporterId");
            this.target = Objects.requireNonNull(target, "target");
            if (reporterId.equals(target.ownerId())) {
                throw new IllegalArgumentException("No puedes reportar tu propio contenido o cuenta.");
            }
            this.reason = requireReason(reason);
            this.createdAt = Objects.requireNonNull(createdAt, "createdAt");
        }

        public UUID reporterId() { return reporterId; }
        public Target target() { return target; }
        public String reason() { return reason; }
        public Instant createdAt() { return createdAt; }
    }

    public static final class Decision {
        private final UUID moderatorId;
        private final Target target;
        private final Action action;
        private final String reason;
        private final Instant createdAt;

        private Decision(UUID moderatorId, Target target, Action action, String reason, Instant createdAt) {
            this.moderatorId = Objects.requireNonNull(moderatorId, "moderatorId");
            this.target = Objects.requireNonNull(target, "target");
            this.action = Objects.requireNonNull(action, "action");
            this.reason = requireReason(reason);
            this.createdAt = Objects.requireNonNull(createdAt, "createdAt");
        }

        public UUID moderatorId() { return moderatorId; }
        public Target target() { return target; }
        public Action action() { return action; }
        public String reason() { return reason; }
        public Instant createdAt() { return createdAt; }
    }

    private ModerationRules() {}

    public static AbuseReport report(UUID reporterId, Target target, String reason, Instant now) {
        Objects.requireNonNull(reporterId, "reporterId");
        Objects.requireNonNull(target, "target");
        Objects.requireNonNull(now, "now");
        return new AbuseReport(reporterId, target, reason, now);
    }

    public static Decision decide(UUID moderatorId, String persistedRole, Target target,
            Action action, String reason, Instant now) {
        Objects.requireNonNull(moderatorId, "moderatorId");
        if (!"ADMIN".equals(persistedRole == null ? null : persistedRole.trim().toUpperCase(Locale.ROOT))) {
            throw new SecurityException("Se requiere una cuenta administradora activa.");
        }
        Objects.requireNonNull(target, "target");
        Objects.requireNonNull(action, "action");
        Objects.requireNonNull(now, "now");
        boolean alertAction = action == Action.HIDE || action == Action.RESTORE;
        if (action != Action.DISMISS && alertAction != (target.type() == TargetType.ALERT)) {
            throw new IllegalArgumentException("La acción no corresponde al tipo de objetivo.");
        }
        return new Decision(moderatorId, target, action, reason, now);
    }

    private static String requireReason(String reason) {
        if (reason == null || reason.isBlank() || reason.trim().length() > 500) {
            throw new IllegalArgumentException("El motivo debe tener entre 1 y 500 caracteres.");
        }
        return reason.trim();
    }
}
