package com.jhandev.transpormap.moderation.api;

import com.jhandev.transpormap.moderation.ModerationRepository;
import com.jhandev.transpormap.moderation.ModerationRules;
import com.jhandev.transpormap.moderation.ModerationService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.sql.SQLException;
import java.util.List;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/v1/admin/moderation")
@ConditionalOnProperty(name = "transpormap.api.enabled", havingValue = "true")
public class ModerationAdminController {
    private final ModerationService service;

    public ModerationAdminController(ModerationService service) {
        this.service = service;
    }

    public record DecisionRequest(@NotNull ModerationRules.TargetType targetType, @NotNull UUID targetId,
            UUID reportId, @NotNull ModerationRules.Action action,
            @NotBlank @Size(max = 500) String reason) {}

    @GetMapping("/reports")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<List<ModerationRepository.ReportRecord>> openReports(@AuthenticationPrincipal Jwt jwt,
            @RequestParam(defaultValue = "50") @Min(1) @Max(100) int limit) throws SQLException {
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                .body(service.openReports(jwt, limit));
    }

    @GetMapping("/decisions")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<List<ModerationRepository.DecisionRecord>> decisions(@AuthenticationPrincipal Jwt jwt,
            @RequestParam(defaultValue = "50") @Min(1) @Max(100) int limit) throws SQLException {
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                .body(service.decisions(jwt, limit));
    }

    @PostMapping("/decisions")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<Void> decide(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody DecisionRequest request)
            throws SQLException {
        service.decide(jwt, request.targetType(), request.targetId(), request.reportId(),
                request.action(), request.reason());
        return ResponseEntity.status(HttpStatus.NO_CONTENT).header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                .build();
    }
}
