package com.jhandev.transpormap.identity.session;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/v1/auth")
@ConditionalOnProperty(name = "transpormap.auth.local.enabled", havingValue = "true")
class LocalSessionController {
    private static final String COOKIE = "tm_refresh";
    private static final String PATH = "/v1/auth/session";
    private final LocalSessionService sessions;
    private final AccessTokens accessTokens;
    private final SessionAttemptLimiter limiter;
    private final boolean secure;

    LocalSessionController(LocalSessionService sessions, AccessTokens accessTokens, SessionAttemptLimiter limiter,
                           @Value("${transpormap.auth.cookie.secure:true}") boolean secure) {
        this.sessions = sessions;
        this.accessTokens = accessTokens;
        this.limiter = limiter;
        this.secure = secure;
    }

    record Credentials(@NotBlank @Email @Size(max = 254) String email,
                       @NotBlank @Size(max = 128) String password) {}
    record Registration(@NotBlank @Email @Size(max = 254) String email,
                        @NotBlank @Size(min = 12, max = 128) String password,
                        @NotBlank @Size(max = 80) String alias) {}
    record TokenResponse(String accessToken, String tokenType, long expiresIn) {}
    record CsrfResponse(String token, String headerName) {}

    @GetMapping("/csrf")
    ResponseEntity<CsrfResponse> csrf(CsrfToken token) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(new CsrfResponse(token.getToken(), token.getHeaderName()));
    }

    @PostMapping("/login")
    ResponseEntity<TokenResponse> login(@Valid @RequestBody Credentials credentials) {
        String email = credentials.email().trim().toLowerCase(Locale.ROOT);
        limiter.acquire(SessionAttemptLimiter.Operation.LOGIN, email);
        return issue(sessions.login(email, credentials.password()), HttpStatus.OK);
    }

    @PostMapping("/register")
    ResponseEntity<TokenResponse> register(@Valid @RequestBody Registration registration) {
        String email = registration.email().trim().toLowerCase(Locale.ROOT);
        limiter.acquire(SessionAttemptLimiter.Operation.REGISTER, email);
        return issue(sessions.register(email, registration.password(), registration.alias()), HttpStatus.CREATED);
    }

    @PostMapping("/session/refresh")
    ResponseEntity<TokenResponse> refresh(@CookieValue(name = COOKIE, required = false) String refresh) {
        String digest = RefreshToken.digest(refresh);
        if (digest == null) throw new LocalSessionService.InvalidRefresh();
        limiter.acquire(SessionAttemptLimiter.Operation.REFRESH, digest);
        return issue(sessions.refresh(refresh), HttpStatus.OK);
    }

    @PostMapping("/session/logout")
    ResponseEntity<Void> logout(@CookieValue(name = COOKIE, required = false) String refresh) {
        sessions.logout(refresh);
        return ResponseEntity.noContent().cacheControl(CacheControl.noStore())
                .header(HttpHeaders.SET_COOKIE, cookie("", Duration.ZERO)).build();
    }

    @ExceptionHandler(LocalSessionService.InvalidCredentials.class)
    ResponseEntity<ProblemDetail> invalidCredentials() {
        return noStore(HttpStatus.UNAUTHORIZED)
                .body(ProblemDetail.forStatusAndDetail(HttpStatus.UNAUTHORIZED, "Correo o contraseña incorrectos."));
    }

    @ExceptionHandler(LocalSessionService.InvalidRefresh.class)
    ResponseEntity<ProblemDetail> invalidRefresh() {
        return noStore(HttpStatus.UNAUTHORIZED)
                .header(HttpHeaders.SET_COOKIE, cookie("", Duration.ZERO))
                .body(ProblemDetail.forStatusAndDetail(HttpStatus.UNAUTHORIZED, "Inicia sesión de nuevo."));
    }

    @ExceptionHandler(LocalSessionService.RegistrationConflict.class)
    ResponseEntity<ProblemDetail> registrationConflict() {
        return noStore(HttpStatus.CONFLICT)
                .body(ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, "No se pudo registrar la cuenta."));
    }

    @ExceptionHandler(LocalSessionService.BadRegistration.class)
    ResponseEntity<ProblemDetail> invalidRegistration() {
        return noStore(HttpStatus.BAD_REQUEST)
                .body(ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "Revisa los datos de registro."));
    }

    @ExceptionHandler(SessionAttemptLimiter.LimitExceeded.class)
    ResponseEntity<ProblemDetail> rateLimited() {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS).cacheControl(CacheControl.noStore())
                .header(HttpHeaders.RETRY_AFTER, "60")
                .body(ProblemDetail.forStatusAndDetail(HttpStatus.TOO_MANY_REQUESTS,
                        "Demasiados intentos. Intenta de nuevo en un minuto."));
    }

    private ResponseEntity<TokenResponse> issue(LocalSessionService.IssuedSession session, HttpStatus status) {
        String access = accessTokens.issue(session.accountId(), session.role());
        long seconds = Math.max(0, Duration.between(Instant.now(), session.refreshExpiresAt()).toSeconds());
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore())
                .header(HttpHeaders.SET_COOKIE, cookie(session.refreshToken(), Duration.ofSeconds(seconds)))
                .body(new TokenResponse(access, "Bearer", AccessTokens.LIFETIME_SECONDS));
    }

    private String cookie(String value, Duration age) {
        return ResponseCookie.from(COOKIE, value).httpOnly(true).secure(secure).sameSite("Strict")
                .path(PATH).maxAge(age).build().toString();
    }

    private static ResponseEntity.BodyBuilder noStore(HttpStatus status) {
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore());
    }
}
