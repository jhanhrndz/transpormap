package com.jhandev.transpormap.alert.api;

import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;

class PostgresUrlPolicyTest {
    @Test void requiresFullVerificationForRemoteDatabases() {
        assertDoesNotThrow(() -> PostgresUrlPolicy.validate("jdbc:postgresql://db.example.test:5432/transpormap?sslmode=verify-full"));
        for (String url : new String[] {
                "jdbc:postgresql://db.example.test/transpormap",
                "jdbc:postgresql://db.example.test/transpormap?sslmode=require",
                "jdbc:postgresql://db.example.test/transpormap?sslmode=disable",
                "jdbc:postgresql://db.example.test/transpormap?sslmode=verify-full&sslmode=disable",
                "jdbc:postgresql://db.example.test/transpormap?sslmode=verify-full&ssl=false",
                "jdbc:postgresql://localhost,db.example.test/transpormap?sslmode=disable"}) {
            assertThrows(IllegalArgumentException.class,() -> PostgresUrlPolicy.validate(url));
        }
    }
    @Test void allowsOnlyExplicitLoopbackWithoutTls() {
        assertDoesNotThrow(() -> PostgresUrlPolicy.validate("jdbc:postgresql://localhost:5432/transpormap"));
        assertDoesNotThrow(() -> PostgresUrlPolicy.validate("jdbc:postgresql://127.0.0.1/transpormap?sslmode=disable"));
        assertThrows(IllegalArgumentException.class,() -> PostgresUrlPolicy.validate("jdbc:postgresql://localhost.example.test/transpormap?sslmode=disable"));
    }
}
