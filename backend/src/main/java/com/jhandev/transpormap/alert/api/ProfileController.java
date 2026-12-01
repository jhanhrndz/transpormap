package com.jhandev.transpormap.alert.api;

import com.jhandev.transpormap.identity.AccountProfileService;
import jakarta.validation.Valid;
import org.hibernate.validator.constraints.CodePointLength;
import jakarta.validation.constraints.NotBlank;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.dao.DataAccessException;
import org.springframework.transaction.TransactionException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/v1/me")
@ConditionalOnProperty(name="transpormap.api.enabled", havingValue="true")
public class ProfileController {
    private final AccountProfileService service;
    public record AliasRequest(@NotBlank @CodePointLength(min=2,max=80) String alias) {}
    public ProfileController(AccountProfileService service) { this.service=service; }

    @GetMapping public AccountProfileService.Profile me(@AuthenticationPrincipal Jwt jwt) {
        return service.me(jwt);
    }
    @PatchMapping public AccountProfileService.Profile updateAlias(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody AliasRequest request) {
        return service.updateAlias(jwt,request.alias());
    }
    @ExceptionHandler(AccountProfileService.Forbidden.class)
    ProblemDetail forbidden() { return problem(HttpStatus.FORBIDDEN,"Acceso denegado"); }
    @ExceptionHandler(IllegalArgumentException.class)
    ProblemDetail invalid() { return problem(HttpStatus.BAD_REQUEST,"Solicitud inválida"); }
    @ExceptionHandler({DataAccessException.class, TransactionException.class})
    ProblemDetail unavailable() { return problem(HttpStatus.SERVICE_UNAVAILABLE,"Servicio temporalmente no disponible"); }
    private static ProblemDetail problem(HttpStatus status,String title) {
        var detail=ProblemDetail.forStatus(status); detail.setTitle(title); return detail;
    }
}
