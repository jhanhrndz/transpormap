package com.jhandev.transpormap.moderation.api;

import com.jhandev.transpormap.moderation.ModerationRepository;
import com.jhandev.transpormap.moderation.ModerationService;
import java.sql.SQLException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice(assignableTypes = {ModerationController.class, ModerationAdminController.class})
public class ModerationApiAdvice {
    @ExceptionHandler(ModerationService.Forbidden.class)
    ProblemDetail forbidden() {
        return problem(HttpStatus.FORBIDDEN, "Acceso denegado");
    }

    @ExceptionHandler(ModerationRepository.Forbidden.class)
    ProblemDetail repositoryForbidden() {
        return problem(HttpStatus.FORBIDDEN, "La cuenta no tiene permisos para esta operación");
    }

    @ExceptionHandler({ModerationService.NotFound.class, ModerationRepository.NotFound.class})
    ProblemDetail notFound() {
        return problem(HttpStatus.NOT_FOUND, "Recurso de moderación no disponible");
    }

    @ExceptionHandler(ModerationRepository.Conflict.class)
    ResponseEntity<ProblemDetail> conflict(ModerationRepository.Conflict cause) {
        var body = problem(HttpStatus.CONFLICT, "Conflicto de moderación");
        body.setDetail(cause.getMessage());
        body.setProperty("code", cause.code());
        if (cause.currentState() != null) body.setProperty("currentState", cause.currentState());
        return ResponseEntity.status(HttpStatus.CONFLICT).header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                .body(body);
    }

    @ExceptionHandler(IllegalArgumentException.class)
    ProblemDetail invalidRequest() {
        return problem(HttpStatus.BAD_REQUEST, "Solicitud de moderación inválida");
    }

    @ExceptionHandler(ModerationRepository.RateLimited.class)
    ResponseEntity<ProblemDetail> rateLimited() {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS).header("Retry-After", "3600")
                .body(problem(HttpStatus.TOO_MANY_REQUESTS, "Límite de reportes alcanzado"));
    }

    @ExceptionHandler(SQLException.class)
    ProblemDetail unavailable() {
        return problem(HttpStatus.SERVICE_UNAVAILABLE, "Servicio temporalmente no disponible");
    }

    private static ProblemDetail problem(HttpStatus status, String title) {
        var result = ProblemDetail.forStatus(status);
        result.setTitle(title);
        return result;
    }
}
