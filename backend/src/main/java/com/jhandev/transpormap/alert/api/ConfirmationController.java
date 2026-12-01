package com.jhandev.transpormap.alert.api;

import com.jhandev.transpormap.alert.ConfirmationRules;
import com.jhandev.transpormap.alert.persistence.ConfirmationRepository;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import java.time.Instant;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.TransactionException;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/v1/alerts/{alertId}/confirmation")
@ConditionalOnProperty(name="transpormap.api.enabled",havingValue="true")
public class ConfirmationController {
    private final ConfirmationService service;
    public ConfirmationController(ConfirmationService service) { this.service=service; }
    public record Request(@NotNull @Pattern(regexp="still_active|no_longer_active") String value) {}
    public record Response(String value,Instant updatedAt) {}
    public record Mine(boolean isAuthor,Response confirmation) {}

    @GetMapping("/me")
    public ResponseEntity<Mine> mine(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID alertId) {
        var mine=service.findMine(jwt,alertId);
        var confirmation=mine.confirmation().map(value -> new Response(switch(value.choice()) {
            case STILL_ACTIVE -> "still_active";
            case NO_LONGER_ACTIVE -> "no_longer_active";
        },value.confirmedAt())).orElse(null);
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL,"private, no-store").body(new Mine(mine.isAuthor(),confirmation));
    }

    @PutMapping
    public Response put(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID alertId,@Valid @RequestBody Request request) {
        var choice=switch(request.value()) {
            case "still_active" -> ConfirmationRules.Choice.STILL_ACTIVE;
            case "no_longer_active" -> ConfirmationRules.Choice.NO_LONGER_ACTIVE;
            default -> throw new IllegalArgumentException("Confirmación inválida");
        };
        var result=service.put(jwt,alertId,choice);
        return new Response(request.value(),result.confirmedAt());
    }
    @DeleteMapping
    public ResponseEntity<Void> delete(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID alertId) {
        service.delete(jwt,alertId); return ResponseEntity.noContent().build();
    }
    @ExceptionHandler(ConfirmationRepository.Forbidden.class)
    ProblemDetail forbidden() { return problem(HttpStatus.FORBIDDEN,"Acceso denegado"); }
    @ExceptionHandler(ConfirmationRepository.NotFound.class)
    ProblemDetail notFound() { return problem(HttpStatus.NOT_FOUND,"Alerta no disponible"); }
    @ExceptionHandler(IllegalArgumentException.class)
    ProblemDetail conflict() { return problem(HttpStatus.CONFLICT,"No se puede confirmar la alerta"); }
    @ExceptionHandler({DataAccessException.class, TransactionException.class})
    ProblemDetail unavailable() { return problem(HttpStatus.SERVICE_UNAVAILABLE,"Servicio temporalmente no disponible"); }
    private static ProblemDetail problem(HttpStatus status,String title) {
        var result=ProblemDetail.forStatus(status);result.setTitle(title);return result;
    }
}
