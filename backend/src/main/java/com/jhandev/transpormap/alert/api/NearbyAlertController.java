package com.jhandev.transpormap.alert.api;

import com.jhandev.transpormap.alert.persistence.AlertRepository;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.sql.SQLException;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/v1/alerts/nearby")
@ConditionalOnProperty(name="transpormap.api.enabled",havingValue="true")
public class NearbyAlertController {
    public record Request(@NotNull @Valid PointRequest center,Integer radiusMeters,String category,String status,
            String severity,String cursor,Integer limit) {}
    private final NearbyAlertService service;
    public NearbyAlertController(NearbyAlertService service) { this.service=service; }
    @PostMapping
    public ResponseEntity<AlertApplicationService.Page> nearby(@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody Request request) throws SQLException {
        var query=new NearbyAlertService.Query(request.center().toDomain(),request.radiusMeters(),request.category(),
                request.status(),request.severity(),request.cursor(),request.limit());
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL,"private, no-store").body(service.find(jwt,query));
    }
    @ExceptionHandler({AlertApplicationService.Forbidden.class,AlertRepository.Unavailable.class})
    ProblemDetail forbidden() { return problem(HttpStatus.FORBIDDEN,"Acceso denegado"); }
    @ExceptionHandler(IllegalArgumentException.class)
    ProblemDetail invalid() { return problem(HttpStatus.BAD_REQUEST,"Solicitud inválida"); }
    @ExceptionHandler(MethodArgumentNotValidException.class)
    ProblemDetail invalidFields() { return problem(HttpStatus.BAD_REQUEST,"Solicitud inválida"); }
    @ExceptionHandler(SQLException.class)
    ProblemDetail unavailable() { return problem(HttpStatus.SERVICE_UNAVAILABLE,"Servicio temporalmente no disponible"); }
    private static ProblemDetail problem(HttpStatus status,String title) {
        var result=ProblemDetail.forStatus(status);result.setTitle(title);return result;
    }
}
