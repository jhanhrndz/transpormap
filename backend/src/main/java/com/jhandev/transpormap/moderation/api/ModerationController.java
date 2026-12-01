package com.jhandev.transpormap.moderation.api;

import com.jhandev.transpormap.moderation.ModerationRepository;
import com.jhandev.transpormap.moderation.ModerationRules;
import com.jhandev.transpormap.moderation.ModerationService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.sql.SQLException;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/v1/moderation/reports")
@ConditionalOnProperty(name = "transpormap.api.enabled", havingValue = "true")
public class ModerationController {
    private final ModerationService service;

    public ModerationController(ModerationService service) {
        this.service = service;
    }

    public record CreateReportRequest(@NotNull ModerationRules.TargetType targetType,
            @NotNull UUID targetId, @NotBlank @Size(max = 500) String reason) {}

    @PostMapping
    public ResponseEntity<ModerationRepository.ReportReceipt> report(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody CreateReportRequest request) throws SQLException {
        var receipt = service.report(jwt, request.targetType(), request.targetId(), request.reason());
        return ResponseEntity.status(receipt.created() ? HttpStatus.CREATED : HttpStatus.OK)
                .header(HttpHeaders.CACHE_CONTROL, "private, no-store").body(receipt);
    }
}
