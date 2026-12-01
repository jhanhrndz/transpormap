package com.jhandev.transpormap.alert.persistence;

import com.jhandev.transpormap.alert.ConfirmationRules;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;
import java.util.Optional;
import javax.sql.DataSource;

public final class JdbcConfirmationRepository {
    public static final class Forbidden extends RuntimeException {}
    public static final class NotFound extends RuntimeException {}
    public record Mine(boolean isAuthor, Optional<ConfirmationRules.Confirmation> confirmation) {}
    private final DataSource dataSource;
    private final Clock clock;

    public JdbcConfirmationRepository(DataSource dataSource, Clock clock) {
        this.dataSource = dataSource;
        this.clock = clock;
    }

    public ConfirmationRules.Confirmation put(UUID voter, UUID alertId, ConfirmationRules.Choice choice) throws SQLException {
        if (choice == null) throw new IllegalArgumentException("Confirmación obligatoria");
        return change(voter, alertId, choice);
    }

    public void delete(UUID voter, UUID alertId) throws SQLException {
        change(voter, alertId, null);
    }

    public Mine findMine(UUID voter, UUID alertId) throws SQLException {
        try (Connection c=dataSource.getConnection()) {
            c.setAutoCommit(false);
            try {
                try (var p=c.prepareStatement("SELECT state FROM transpormap_private.tm_account WHERE id=? FOR SHARE")) {
                    p.setObject(1,voter);
                    try(var r=p.executeQuery()) { if(!r.next() || !"ACTIVE".equals(r.getString(1))) throw new Forbidden(); }
                }
                UUID author;
                try (var p=c.prepareStatement("SELECT author_id FROM transpormap_private.tm_alert WHERE id=? AND removed_at IS NULL FOR SHARE")) {
                    p.setObject(1,alertId);
                    try(var r=p.executeQuery()) { if(!r.next()) throw new NotFound(); author=r.getObject(1,UUID.class); }
                }
                Optional<ConfirmationRules.Confirmation> result;
                try(var p=c.prepareStatement("SELECT value,updated_at FROM transpormap_private.tm_confirmation WHERE alert_id=? AND voter_id=?")) {
                    p.setObject(1,alertId);p.setObject(2,voter);
                    try(var r=p.executeQuery()) {
                        result=r.next() ? Optional.of(new ConfirmationRules.Confirmation(parse(r.getString(1)),r.getObject(2,OffsetDateTime.class).toInstant())) : Optional.empty();
                    }
                }
                c.commit();return new Mine(author.equals(voter),result);
            } catch(SQLException | RuntimeException e) { c.rollback();throw e; }
        }
    }

    private ConfirmationRules.Confirmation change(UUID voter, UUID alertId, ConfirmationRules.Choice choice) throws SQLException {
        try (Connection c = dataSource.getConnection()) {
            c.setAutoCommit(false);
            try {
                try (var p = c.prepareStatement("SELECT state FROM transpormap_private.tm_account WHERE id=? FOR SHARE")) {
                    p.setObject(1, voter);
                    try (var r=p.executeQuery()) { if (!r.next() || !"ACTIVE".equals(r.getString(1))) throw new Forbidden(); }
                }
                UUID author;
                Instant expires, closed;
                try (var p=c.prepareStatement("SELECT author_id,expires_at,closed_at,removed_at FROM transpormap_private.tm_alert WHERE id=? FOR UPDATE")) {
                    p.setObject(1,alertId);
                    try (var r=p.executeQuery()) {
                        if (!r.next() || r.getObject(4) != null) throw new NotFound();
                        author=r.getObject(1,UUID.class);
                        expires=r.getObject(2,OffsetDateTime.class).toInstant();
                        var value=r.getObject(3,OffsetDateTime.class); closed=value == null ? null : value.toInstant();
                    }
                }
                ConfirmationRules.Confirmation previous=null;
                try (var p=c.prepareStatement("SELECT value,updated_at FROM transpormap_private.tm_confirmation WHERE alert_id=? AND voter_id=?")) {
                    p.setObject(1,alertId);p.setObject(2,voter);
                    try(var r=p.executeQuery()) {
                        if(r.next()) previous=new ConfirmationRules.Confirmation(parse(r.getString(1)),r.getObject(2,OffsetDateTime.class).toInstant());
                    }
                }
                var next=ConfirmationRules.change(author,voter,expires,closed,null,previous,choice,clock.instant());
                if (choice==null) {
                    try(var p=c.prepareStatement("DELETE FROM transpormap_private.tm_confirmation WHERE alert_id=? AND voter_id=?")) {
                        p.setObject(1,alertId);p.setObject(2,voter);p.executeUpdate();
                    }
                } else if (!next.equals(previous)) {
                    try(var p=c.prepareStatement("INSERT INTO transpormap_private.tm_confirmation(alert_id,voter_id,value,updated_at) VALUES (?,?,?,?) ON CONFLICT (alert_id,voter_id) DO UPDATE SET value=EXCLUDED.value,updated_at=EXCLUDED.updated_at RETURNING updated_at")) {
                        p.setObject(1,alertId);p.setObject(2,voter);p.setString(3,format(next.choice()));
                        p.setObject(4,next.confirmedAt().atOffset(ZoneOffset.UTC));
                        try (var r=p.executeQuery()) {
                            if (!r.next()) throw new SQLException("Confirmación no guardada");
                            next=new ConfirmationRules.Confirmation(next.choice(),r.getObject(1,OffsetDateTime.class).toInstant());
                        }
                    }
                }
                c.commit(); return next;
            } catch (SQLException | RuntimeException e) { c.rollback(); throw e; }
        }
    }

    private static ConfirmationRules.Choice parse(String value) throws SQLException {
        return switch(value) {
            case "still_active" -> ConfirmationRules.Choice.STILL_ACTIVE;
            case "no_longer_active" -> ConfirmationRules.Choice.NO_LONGER_ACTIVE;
            default -> throw new SQLException("Confirmación almacenada no válida");
        };
    }
    private static String format(ConfirmationRules.Choice value) {
        return switch(value) { case STILL_ACTIVE -> "still_active"; case NO_LONGER_ACTIVE -> "no_longer_active"; };
    }
}
