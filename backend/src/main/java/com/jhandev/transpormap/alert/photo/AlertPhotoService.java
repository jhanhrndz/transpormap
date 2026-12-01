package com.jhandev.transpormap.alert.photo;

import com.jhandev.transpormap.alert.persistence.AlertRepository;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import java.io.IOException;
import java.sql.SQLException;
import java.util.UUID;
import org.springframework.security.oauth2.jwt.Jwt;

public final class AlertPhotoService {
    public record Photo(byte[] content, String sha256) {}
    public static final class Forbidden extends RuntimeException {}
    private final AccountRepository accounts;
    private final AlertRepository alerts;
    private final LocalPhotoStorage storage;

    public AlertPhotoService(AccountRepository accounts, AlertRepository alerts, LocalPhotoStorage storage) {
        this.accounts = accounts; this.alerts = alerts; this.storage = storage;
    }

    public void upload(Jwt jwt, UUID alertId, byte[] input) throws SQLException, IOException {
        UUID account = accounts.findActive(jwt.getClaimAsString("iss"), jwt.getSubject())
                .orElseThrow(Forbidden::new).id();
        byte[] normalized = PhotoContent.normalize(input);
        String key = storage.save(normalized);
        try {
            boolean inserted = alerts.attachPhoto(account, alertId, key, normalized.length, sha256(normalized));
            if (!inserted) storage.delete(key);
        }
        catch (SQLException | RuntimeException e) { storage.delete(key); throw e; }
    }

    public Photo read(Jwt jwt, UUID alertId) throws SQLException, IOException {
        UUID account = accounts.findActive(jwt.getClaimAsString("iss"), jwt.getSubject())
                .orElseThrow(Forbidden::new).id();
        var metadata = alerts.photo(account, alertId).orElseThrow(AlertRepository.Unavailable::new);
        byte[] content = storage.read(metadata.key());
        if (content.length != metadata.size() || !sha256(content).equals(metadata.sha256()))
            throw new IOException("La evidencia no superó la verificación de integridad.");
        return new Photo(content, metadata.sha256());
    }

    private static String sha256(byte[] bytes) {
        try { return java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
}
