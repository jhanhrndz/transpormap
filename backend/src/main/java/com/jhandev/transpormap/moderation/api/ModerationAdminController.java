package com.jhandev.transpormap.moderation.api;

import com.jhandev.transpormap.alert.api.AlertApplicationService;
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
import org.springframework.web.bind.annotation.PathVariable;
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
    private final AlertApplicationService alerts;

    public ModerationAdminController(ModerationService service, AlertApplicationService alerts) {
        this.service = service;
        this.alerts = alerts;
    }

    public record DecisionRequest(@NotNull ModerationRules.TargetType targetType, @NotNull UUID targetId,
            UUID reportId, @NotNull ModerationRules.Action action,
            @NotBlank @Size(max = 500) String reason) {}
    public record ReversalRequest(@NotBlank @Size(max = 500) String reason) {}

    public record ReportDetail(ModerationRepository.QueueReport report, ModerationRepository.ReportOwner owner,
            AlertApplicationService.View alert, ModerationRepository.Resolution decision,
            List<ModerationRules.Action> allowedActions) {}

    @GetMapping("/reports")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ModerationService.QueuePage> reports(@AuthenticationPrincipal Jwt jwt,
            @RequestParam(defaultValue = "open") String state,
            @RequestParam(required = false) @Size(max = 120) String search,
            @RequestParam(required = false) @Size(max = ModerationService.MAX_QUEUE_CURSOR_LENGTH) String cursor,
            @RequestParam(defaultValue = "50") @Min(1) @Max(100) int limit) throws SQLException {
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                .body(service.queue(jwt, state, search, cursor, limit));
    }

    @GetMapping("/reports/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ReportDetail> report(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id)
            throws SQLException {
        var detail = service.reportDetail(jwt, id);
        var row = detail.row();
        var alert = row.targetPresent() && row.report().target().type() == ModerationRules.TargetType.ALERT
                ? alerts.find(jwt, row.report().target().id()) : null;
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                .body(new ReportDetail(row.report(), row.owner(), alert, detail.decision(), detail.allowedActions()));
    }

    @GetMapping("/decisions")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ModerationService.RegistryPage<ModerationRepository.HistoryEntry>> decisions(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam(required = false) @Size(max = 120) String search,
            @RequestParam(required = false) @Size(max = ModerationService.MAX_QUEUE_CURSOR_LENGTH) String cursor,
            @RequestParam(defaultValue = "50") @Min(1) @Max(100) int limit) throws SQLException {
        return privateResponse(service.history(jwt, search, cursor, limit));
    }

    @GetMapping("/hidden-alerts")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ModerationService.RegistryPage<ModerationRepository.HiddenAlert>> hiddenAlerts(
            @AuthenticationPrincipal Jwt jwt, @RequestParam(required = false) @Size(max = 120) String search,
            @RequestParam(required = false) @Size(max = ModerationService.MAX_QUEUE_CURSOR_LENGTH) String cursor,
            @RequestParam(defaultValue = "50") @Min(1) @Max(100) int limit) throws SQLException {
        return privateResponse(service.hiddenAlerts(jwt, search, cursor, limit));
    }

    @GetMapping("/suspended-accounts")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ModerationService.RegistryPage<ModerationRepository.SuspendedAccount>> suspendedAccounts(
            @AuthenticationPrincipal Jwt jwt, @RequestParam(required = false) @Size(max = 120) String search,
            @RequestParam(required = false) @Size(max = ModerationService.MAX_QUEUE_CURSOR_LENGTH) String cursor,
            @RequestParam(defaultValue = "50") @Min(1) @Max(100) int limit) throws SQLException {
        return privateResponse(service.suspendedAccounts(jwt, search, cursor, limit));
    }

    @GetMapping("/indicators")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ModerationRepository.Indicators> indicators(@AuthenticationPrincipal Jwt jwt)
            throws SQLException {
        return privateResponse(service.indicators(jwt));
    }

    @PostMapping("/decisions/{id}/reversal")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<Void> reverse(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
            @Valid @RequestBody ReversalRequest request) throws SQLException {
        service.reverse(jwt, id, request.reason());
        return ResponseEntity.noContent().header(HttpHeaders.CACHE_CONTROL, "private, no-store").build();
    }

    private static <T> ResponseEntity<T> privateResponse(T value) {
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "private, no-store").body(value);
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
