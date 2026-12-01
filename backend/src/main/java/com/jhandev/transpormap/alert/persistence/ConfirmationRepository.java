package com.jhandev.transpormap.alert.persistence;

import com.jhandev.transpormap.alert.ConfirmationRules;
import java.util.Optional;
import java.util.UUID;

public interface ConfirmationRepository {
    record Mine(boolean isAuthor, Optional<ConfirmationRules.Confirmation> confirmation) {}

    final class Forbidden extends RuntimeException {}
    final class NotFound extends RuntimeException {}

    ConfirmationRules.Confirmation put(UUID voter, UUID alertId, ConfirmationRules.Choice choice)
            throws IllegalArgumentException;
    void delete(UUID voter, UUID alertId);
    Mine findMine(UUID voter, UUID alertId);
}
