package com.jhandev.transpormap;

import java.util.Map;
import java.sql.SQLException;
import javax.sql.DataSource;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class HealthController {
    private final ObjectProvider<DataSource> sources;

    HealthController(ObjectProvider<DataSource> sources) { this.sources = sources; }

    @GetMapping("/v1/health")
    ResponseEntity<Map<String, String>> health() {
        DataSource source = sources.getIfAvailable();
        if (source == null) return ResponseEntity.ok(Map.of("status", "up"));
        try (var connection = source.getConnection()) {
            if (connection.isValid(2)) return ResponseEntity.ok(Map.of("status", "up"));
        } catch (SQLException ignored) {
            // No internal database details are exposed to anonymous clients.
        }
        return ResponseEntity.status(503).body(Map.of("status", "down"));
    }
}
