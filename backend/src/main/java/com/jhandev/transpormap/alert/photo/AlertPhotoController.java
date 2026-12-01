package com.jhandev.transpormap.alert.photo;

import java.io.IOException;
import java.sql.SQLException;
import java.util.UUID;
import jakarta.servlet.http.HttpServletRequest;
import com.jhandev.transpormap.alert.persistence.AlertRepository;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/v1/alerts/{alertId}/photo")
@ConditionalOnProperty(name="transpormap.api.enabled", havingValue="true")
public class AlertPhotoController {
    private final AlertPhotoService photos;
    public AlertPhotoController(AlertPhotoService photos) { this.photos=photos; }

    @PostMapping(consumes={"image/jpeg", "application/octet-stream"})
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void upload(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID alertId,HttpServletRequest request)
            throws SQLException, IOException {
        if (request.getContentLengthLong() > PhotoContent.MAX_BYTES) throw new PayloadTooLarge();
        byte[] content=request.getInputStream().readNBytes(PhotoContent.MAX_BYTES + 1);
        if (content.length > PhotoContent.MAX_BYTES) throw new PayloadTooLarge();
        photos.upload(jwt,alertId,content);
    }

    @GetMapping(produces="image/jpeg")
    public ResponseEntity<byte[]> read(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID alertId)
            throws SQLException, IOException {
        var photo=photos.read(jwt,alertId);
        return ResponseEntity.ok().contentType(MediaType.IMAGE_JPEG).cacheControl(CacheControl.noStore())
                .header("X-Content-Type-Options","nosniff").header("Content-Security-Policy","default-src 'none'")
                .header(HttpHeaders.ETAG,'"'+photo.sha256()+'"').body(photo.content());
    }

    @ExceptionHandler(PhotoContent.InvalidPhoto.class)
    ProblemDetail invalidPhoto() { return problem(HttpStatus.BAD_REQUEST,"Foto inválida"); }
    @ExceptionHandler(AlertRepository.Unavailable.class)
    ProblemDetail denied() { return problem(HttpStatus.NOT_FOUND,"Foto no disponible"); }
    @ExceptionHandler(AlertPhotoService.Forbidden.class)
    ProblemDetail accountDenied() { return problem(HttpStatus.FORBIDDEN,"Cuenta no autorizada"); }
    @ExceptionHandler(AlertRepository.Conflict.class)
    ProblemDetail conflict() { return problem(HttpStatus.CONFLICT,"La alerta ya tiene otra foto"); }
    @ExceptionHandler(IOException.class)
    ProblemDetail storageFailure() { return problem(HttpStatus.SERVICE_UNAVAILABLE,"Evidencia no disponible"); }
    @ExceptionHandler(SQLException.class)
    ProblemDetail databaseFailure() { return problem(HttpStatus.SERVICE_UNAVAILABLE,"Servicio temporalmente no disponible"); }
    private static ProblemDetail problem(HttpStatus status,String title) {
        var detail=ProblemDetail.forStatus(status); detail.setTitle(title); return detail;
    }
    @ExceptionHandler(PayloadTooLarge.class)
    ProblemDetail tooLarge() { return problem(HttpStatus.PAYLOAD_TOO_LARGE,"Photo exceeds 5 MiB"); }
    static final class PayloadTooLarge extends RuntimeException {}
}
