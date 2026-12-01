package com.jhandev.transpormap.alert.api;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.dao.DataAccessException;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.TransactionException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
@ConditionalOnProperty(name = "transpormap.api.enabled", havingValue = "true")
class AlertEventStreamController {
    private final AlertEventStreams streams;

    AlertEventStreamController(AlertEventStreams streams) {
        this.streams = streams;
    }

    @GetMapping(path = "/v1/alerts/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    ResponseEntity<SseEmitter> stream(@AuthenticationPrincipal Jwt jwt) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate())
                .header("X-Accel-Buffering", "no").body(streams.open(jwt));
    }

    @ExceptionHandler(AlertApplicationService.Forbidden.class)
    ProblemDetail forbidden() {
        return ProblemDetail.forStatusAndDetail(HttpStatus.FORBIDDEN, "La cuenta no tiene acceso a las alertas.");
    }

    @ExceptionHandler(AlertEventStreams.TokenExpired.class)
    ProblemDetail expired() {
        return ProblemDetail.forStatusAndDetail(HttpStatus.UNAUTHORIZED, "La sesión necesita renovarse.");
    }

    @ExceptionHandler(AlertEventStreams.CapacityReached.class)
    ResponseEntity<ProblemDetail> capacityReached() {
        var problem = ProblemDetail.forStatusAndDetail(HttpStatus.TOO_MANY_REQUESTS, "Hay demasiadas conexiones abiertas.");
        return ResponseEntity.status(problem.getStatus()).header(HttpHeaders.RETRY_AFTER, "15").body(problem);
    }

    @ExceptionHandler({DataAccessException.class, TransactionException.class})
    ProblemDetail unavailable() {
        return ProblemDetail.forStatusAndDetail(HttpStatus.SERVICE_UNAVAILABLE, "Actualizaciones temporalmente no disponibles.");
    }
}
