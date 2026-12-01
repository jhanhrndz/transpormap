package com.jhandev.transpormap.alert.persistence;

import com.jhandev.transpormap.alert.ConfirmationRules;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import jakarta.persistence.EntityManager;
import java.time.Clock;
import java.time.temporal.ChronoUnit;
import java.util.Optional;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
@Transactional
@ConditionalOnProperty(name = "transpormap.api.enabled", havingValue = "true")
class JpaConfirmationRepository implements ConfirmationRepository {
    private final AccountRepository accounts;
    private final AlertRows alerts;
    private final ConfirmationRows confirmations;
    private final EntityManager entityManager;
    private final Clock clock;

    JpaConfirmationRepository(AccountRepository accounts, AlertRows alerts, ConfirmationRows confirmations,
            EntityManager entityManager, ObjectProvider<Clock> clocks) {
        this.accounts = accounts;
        this.alerts = alerts;
        this.confirmations = confirmations;
        this.entityManager = entityManager;
        this.clock = clocks.getIfAvailable(Clock::systemUTC);
    }

    @Override
    public ConfirmationRules.Confirmation put(UUID voter, UUID alertId, ConfirmationRules.Choice choice)
            throws IllegalArgumentException {
        if (choice == null) throw new IllegalArgumentException("Confirmación obligatoria");
        requireActive(voter);
        var alert = visible(alerts.findLocked(alertId));
        var existing = confirmations.findById(new AlertConfirmationEntity.Key(alertId, voter)).orElse(null);
        var previous = existing == null ? null : existing.view();
        var next = ConfirmationRules.change(alert.authorId, voter, alert.expiresAt, alert.closedAt, alert.removedAt,
                previous, choice, clock.instant());
        if (next.equals(previous)) return previous;

        // Match PostgreSQL's timestamp precision so the write response and subsequent reads agree.
        var stored = new ConfirmationRules.Confirmation(next.choice(),
                next.confirmedAt().plusNanos(500).truncatedTo(ChronoUnit.MICROS));
        if (existing == null) entityManager.persist(new AlertConfirmationEntity(alertId, voter, stored));
        else existing.update(stored);
        return stored;
    }

    @Override
    public void delete(UUID voter, UUID alertId) {
        requireActive(voter);
        visible(alerts.findLocked(alertId));
        confirmations.findById(new AlertConfirmationEntity.Key(alertId, voter)).ifPresent(entityManager::remove);
    }

    @Override
    public Mine findMine(UUID voter, UUID alertId) {
        requireActive(voter);
        var alert = visible(alerts.findShared(alertId));
        var confirmation = confirmations.findById(new AlertConfirmationEntity.Key(alertId, voter))
                .map(AlertConfirmationEntity::view);
        return new Mine(alert.authorId.equals(voter), confirmation);
    }

    private void requireActive(UUID voter) {
        accounts.lockActive(voter).orElseThrow(Forbidden::new);
    }

    private static AlertEntity visible(Optional<AlertEntity> alert) {
        return alert.filter(row -> row.removedAt == null).orElseThrow(NotFound::new);
    }
}
