package com.jhandev.transpormap.alert.api;

import com.jhandev.transpormap.alert.AlertSearch;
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
@RequestMapping("/v1/alerts/map")
@ConditionalOnProperty(name="transpormap.api.enabled",havingValue="true")
public class MapAlertController {
    public record Bounds(@NotNull Double south,@NotNull Double west,@NotNull Double north,@NotNull Double east) {
        AlertSearch.Bounds toDomain() { return new AlertSearch.Bounds(south,west,north,east); }
    }
    public record Corridor(@NotNull @Valid PointRequest start,@NotNull @Valid PointRequest end) {
        AlertSearch.Corridor toDomain() { return new AlertSearch.Corridor(start.toDomain(),end.toDomain()); }
    }
    public record Request(@NotNull @Valid Bounds bounds,String category,String severity,String status,
            @Valid PointRequest center,@Valid Corridor corridor,Integer radiusMeters) {}
    private final MapAlertService service;
    public MapAlertController(MapAlertService service) { this.service=service; }
    @PostMapping
    public ResponseEntity<MapAlertService.MapResponse> map(@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody Request request) throws SQLException {
        int radius = request.radiusMeters() == null ? AlertSearch.DEFAULT_RADIUS_METERS : request.radiusMeters();
        var search=new AlertSearch(request.bounds().toDomain(),request.center()==null?null:request.center().toDomain(),
                request.corridor()==null?null:request.corridor().toDomain(),request.category(),request.severity(),request.status(),radius);
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL,"private, no-store").body(service.map(jwt,search));
    }
    @ExceptionHandler({AlertApplicationService.Forbidden.class,AlertRepository.Unavailable.class})
    ProblemDetail forbidden() { return problem(HttpStatus.FORBIDDEN,"Acceso denegado"); }
    @ExceptionHandler({IllegalArgumentException.class,MethodArgumentNotValidException.class})
    ProblemDetail invalid() { return problem(HttpStatus.BAD_REQUEST,"Solicitud inválida"); }
    @ExceptionHandler(SQLException.class)
    ProblemDetail unavailable() { return problem(HttpStatus.SERVICE_UNAVAILABLE,"Servicio temporalmente no disponible"); }
    private static ProblemDetail problem(HttpStatus status,String title) {
        var p=ProblemDetail.forStatus(status);p.setTitle(title);return p;
    }
}
