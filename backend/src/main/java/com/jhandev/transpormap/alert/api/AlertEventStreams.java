package com.jhandev.transpormap.alert.api;

import com.jhandev.transpormap.alert.AlertPublished;
import com.jhandev.transpormap.identity.AccountSuspended;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@Service
@ConditionalOnProperty(name = "transpormap.api.enabled", havingValue = "true")
class AlertEventStreams {
    private static final int MAX_CONNECTIONS = 32;
    private static final int MAX_PER_ACCOUNT = 4;
    private static final Duration HEARTBEAT = Duration.ofSeconds(15);

    static final class CapacityReached extends RuntimeException {}
    static final class TokenExpired extends RuntimeException {}

    private static final class Subscriber {
        final UUID accountId;
        final Instant expiresAt;
        final SseEmitter emitter;
        long lastNotice;
        Instant lastWrite;

        Subscriber(UUID accountId, Instant expiresAt, Instant now, long lastNotice) {
            this.accountId = accountId;
            this.expiresAt = expiresAt;
            this.emitter = new SseEmitter(Math.max(1, Duration.between(now, expiresAt).toMillis()));
            this.lastNotice = lastNotice;
            this.lastWrite = now;
        }
    }

    private final AccountRepository accounts;
    private final Clock clock;
    private final AtomicLong notices = new AtomicLong();
    private final Set<Subscriber> subscribers = ConcurrentHashMap.newKeySet();

    AlertEventStreams(AccountRepository accounts, ObjectProvider<Clock> clocks) {
        this.accounts = accounts;
        this.clock = clocks.getIfAvailable(Clock::systemUTC);
    }

    @Transactional
    public SseEmitter open(Jwt jwt) {
        UUID accountId = accounts.findActive(jwt.getClaimAsString("iss"), jwt.getSubject())
                .orElseThrow(AlertApplicationService.Forbidden::new).id();
        // Registration and suspension use the same account lock until the emitter is visible.
        accounts.lockActive(accountId).orElseThrow(AlertApplicationService.Forbidden::new);
        Instant now = clock.instant();
        Instant expiresAt = jwt.getExpiresAt();
        if (expiresAt == null || !expiresAt.isAfter(now)) throw new TokenExpired();
        return register(accountId, expiresAt, now);
    }

    private synchronized SseEmitter register(UUID accountId, Instant expiresAt, Instant now) {
        if (subscribers.size() >= MAX_CONNECTIONS
                || subscribers.stream().filter(subscriber -> subscriber.accountId.equals(accountId)).count() >= MAX_PER_ACCOUNT) {
            throw new CapacityReached();
        }
        var subscriber = new Subscriber(accountId, expiresAt, now, notices.get());
        subscriber.emitter.onCompletion(() -> subscribers.remove(subscriber));
        subscriber.emitter.onError(error -> subscribers.remove(subscriber));
        subscriber.emitter.onTimeout(() -> close(subscriber));
        // MVC initializes the emitter after open returns, so this first event is queued.
        if (send(subscriber, event("ready"))) subscribers.add(subscriber);
        return subscriber.emitter;
    }

    @TransactionalEventListener
    public void onAlertPublished(AlertPublished event) {
        invalidate();
    }

    void invalidate() {
        notices.incrementAndGet();
    }

    @TransactionalEventListener
    public void onAccountSuspended(AccountSuspended event) {
        for (var subscriber : subscribers) {
            if (subscriber.accountId.equals(event.accountId())) close(subscriber);
        }
    }

    // Coalesce invalidations and keep servlet writes off the publication transaction thread.
    @Scheduled(fixedDelay = 1_000)
    void deliver() {
        long latest = notices.get();
        for (var subscriber : subscribers) {
            Instant now = clock.instant();
            if (!now.isBefore(subscriber.expiresAt)) {
                close(subscriber);
            } else if (subscriber.lastNotice < latest) {
                if (send(subscriber, event("alerts-changed"))) {
                    subscriber.lastNotice = latest;
                    subscriber.lastWrite = now;
                }
            } else if (!now.isBefore(subscriber.lastWrite.plus(HEARTBEAT))) {
                if (send(subscriber, SseEmitter.event().comment("keep-alive"))) subscriber.lastWrite = now;
            }
        }
    }

    private static SseEmitter.SseEventBuilder event(String name) {
        return SseEmitter.event().name(name).data("{}");
    }

    private boolean send(Subscriber subscriber, SseEmitter.SseEventBuilder event) {
        try {
            subscriber.emitter.send(event);
            return true;
        } catch (IOException | IllegalStateException disconnected) {
            subscribers.remove(subscriber);
            return false;
        }
    }

    private void close(Subscriber subscriber) {
        if (subscribers.remove(subscriber)) subscriber.emitter.complete();
    }
}
