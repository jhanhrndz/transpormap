package com.jhandev.transpormap.alert.api;

import com.jhandev.transpormap.alert.ColombiaCoverage;
import com.jhandev.transpormap.alert.persistence.AlertRepository;
import jakarta.validation.Valid;
import java.sql.SQLException;
import java.util.Map;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.dao.DataAccessException;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.TransactionException;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/v1")
@ConditionalOnProperty(name="transpormap.api.enabled", havingValue="true")
public class AlertController {
    private final AlertApplicationService service;
    public AlertController(AlertApplicationService service) { this.service=service; }

    @GetMapping("/alerts")
    public AlertApplicationService.Page list(@AuthenticationPrincipal Jwt jwt,@RequestParam Map<String,String> params) throws SQLException {
        if (!java.util.Set.of("limit","cursor","category","severity","status").containsAll(params.keySet())) {
            throw new IllegalArgumentException("Filtro no disponible");
        }
        int limit;
        try { limit=Integer.parseInt(params.getOrDefault("limit","20")); }
        catch (NumberFormatException e) { throw new IllegalArgumentException("Límite inválido"); }
        if (!params.containsKey("category") && !params.containsKey("severity") && !params.containsKey("status")) {
            return service.list(jwt,limit,params.get("cursor"));
        }
        return service.list(jwt,limit,params.get("cursor"),params.get("category"),params.get("severity"),params.get("status"));
    }
    @GetMapping("/me/alerts")
    public ResponseEntity<AlertApplicationService.Page> listOwn(@AuthenticationPrincipal Jwt jwt,
            @RequestParam(defaultValue = "20") int limit, @RequestParam(required = false) String cursor)
            throws SQLException {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate())
                .body(service.listOwn(jwt, limit, cursor));
    }
    @GetMapping("/alerts/{id}")
    public AlertApplicationService.View find(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID id) throws SQLException {
        return service.find(jwt,id);
    }
    @PutMapping("/alerts/{id}/closure")
    public AlertApplicationService.View close(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) throws SQLException {
        return service.close(jwt, id);
    }
    @GetMapping("/me/reputation")
    public ResponseEntity<AlertApplicationService.Reputation> reputation(@AuthenticationPrincipal Jwt jwt)
            throws SQLException {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(service.reputation(jwt));
    }
    @PostMapping("/alerts")
    public ResponseEntity<AlertApplicationService.View> create(@AuthenticationPrincipal Jwt jwt,
            @RequestHeader("Idempotency-Key") String key,@Valid @RequestBody CreateAlertRequest request) throws SQLException {
        var result=service.create(jwt,key,request);
        return ResponseEntity.status(result.created()?HttpStatus.CREATED:HttpStatus.OK).body(result.alert());
    }
    @ExceptionHandler({AlertApplicationService.Forbidden.class,AlertRepository.Unavailable.class})
    ProblemDetail forbidden() { return problem(HttpStatus.FORBIDDEN,"Acceso denegado"); }
    @ExceptionHandler(AlertRepository.ClosureForbidden.class)
    ProblemDetail closureForbidden() { return problem(HttpStatus.FORBIDDEN, "Tu cuenta no puede cerrar esta alerta."); }
    @ExceptionHandler(AlertRepository.ClosureExpired.class)
    ProblemDetail closureExpired() {
        var detail = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, "La alerta ya venció y no se puede cerrar.");
        detail.setTitle("Alerta vencida");
        detail.setProperty("code", "alert_already_expired");
        return detail;
    }
    @ExceptionHandler(AlertApplicationService.NotFound.class)
    ProblemDetail notFound() { return problem(HttpStatus.NOT_FOUND,"Alerta no disponible"); }
    @ExceptionHandler(AlertRepository.Conflict.class)
    ProblemDetail conflict() { return problem(HttpStatus.CONFLICT,"Conflicto con un envío anterior"); }
    @ExceptionHandler(IllegalArgumentException.class)
    ProblemDetail invalid() { return problem(HttpStatus.BAD_REQUEST,"Solicitud inválida"); }
    @ExceptionHandler(ColombiaCoverage.OutsideColombia.class)
    ProblemDetail outsideColombia() {
        var detail = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST,
                "Coloca el pin en tierra dentro de Colombia para publicar.");
        detail.setTitle("Ubicación fuera de Colombia");
        detail.setProperty("code", "location_outside_colombia");
        return detail;
    }
    @ExceptionHandler(AlertRepository.RateLimited.class)
    ResponseEntity<ProblemDetail> rateLimited(AlertRepository.RateLimited exception) {
        var detail = problem(HttpStatus.TOO_MANY_REQUESTS, "Límite de publicaciones alcanzado");
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .header(org.springframework.http.HttpHeaders.RETRY_AFTER, Long.toString(exception.retryAfterSeconds()))
                .body(detail);
    }
    @ExceptionHandler({SQLException.class, DataAccessException.class, TransactionException.class})
    ProblemDetail unavailable() { return problem(HttpStatus.SERVICE_UNAVAILABLE,"Servicio temporalmente no disponible"); }
    private static ProblemDetail problem(HttpStatus status,String title) {
        var detail=ProblemDetail.forStatus(status); detail.setTitle(title); return detail;
    }
}
