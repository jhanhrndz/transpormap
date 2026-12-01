package com.jhandev.transpormap.identity;

import java.time.Instant;
import java.util.UUID;

public record AccountSuspended(UUID accountId, Instant occurredAt) {}
