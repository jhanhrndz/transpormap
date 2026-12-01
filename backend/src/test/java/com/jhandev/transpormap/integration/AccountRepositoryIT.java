package com.jhandev.transpormap.integration;

import static org.junit.jupiter.api.Assertions.*;

import com.jhandev.transpormap.identity.persistence.AccountRepository;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.postgresql.ds.PGSimpleDataSource;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.dao.DataIntegrityViolationException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import com.jhandev.transpormap.alert.persistence.PostgisInfrastructure;

@Testcontainers
class AccountRepositoryIT {
    private static final DockerImageName IMAGE = DockerImageName.parse(
            "postgis/postgis@sha256:b2379049e1d7623127ec61ba802a44706109bf91c23ec76b8f323888fd037ed9")
            .asCompatibleSubstituteFor("postgres");
    @Container private static final PostgreSQLContainer DATABASE = new PostgreSQLContainer(IMAGE);
    private static PGSimpleDataSource source;
    private static ConfigurableApplicationContext context;
    private static AccountRepository repo;

    @BeforeAll
    static void startAccounts() throws Exception {
        source = new PGSimpleDataSource();
        source.setUrl(DATABASE.getJdbcUrl());
        source.setUser(DATABASE.getUsername());
        source.setPassword(DATABASE.getPassword());
        PostgisInfrastructure.connectAndMigrate(DATABASE.getJdbcUrl(), DATABASE.getUsername(), DATABASE.getPassword());
        context = AccountRepositoryTestContext.open(source);
        repo = context.getBean(AccountRepository.class);
    }

    @AfterAll
    static void closeAccounts() {
        if (context != null) context.close();
    }

    @Test
    void identityIsBoundToIssuerAndSubjectAndSuspendedUsersAreRejected() throws Exception {
        UUID id=UUID.randomUUID();
        try (var connection=source.getConnection();
             var p=connection.prepareStatement("INSERT INTO transpormap_private.tm_account VALUES (?, ?, ?, ?, ?, ?)")) {
            p.setObject(1,id); p.setString(2,"https://one.example.test"); p.setString(3,"same-sub");
            p.setString(4,"Demo"); p.setString(5,"ACTIVE"); p.setString(6,"USER"); p.executeUpdate();
        }
        assertEquals(id,repo.findActive("https://one.example.test","same-sub").orElseThrow().id());
        assertTrue(repo.findActive("https://two.example.test","same-sub").isEmpty());
        try (var connection=source.getConnection(); var p=connection.prepareStatement("UPDATE transpormap_private.tm_account SET state='SUSPENDED' WHERE id=?")) {
            p.setObject(1,id); p.executeUpdate();
        }
        assertTrue(repo.findActive("https://one.example.test","same-sub").isEmpty());
    }

    @Test
    void concurrentRegistrationKeepsOnlyOneAccountAndCredential() throws Exception {
        String suffix = UUID.randomUUID().toString();
        String email = suffix + "@example.invalid";
        var pool=java.util.concurrent.Executors.newFixedThreadPool(2);
        try {
            var gate = new java.util.concurrent.CountDownLatch(1);
            var first = pool.submit(() -> {
                gate.await();
                return registerOnce(email, "Primero-" + suffix);
            });
            var second = pool.submit(() -> {
                gate.await();
                return registerOnce(email, "Segundo-" + suffix);
            });
            gate.countDown();
            assertNotEquals(first.get(), second.get());
            var login = repo.findLogin(email).orElseThrow();
            assertEquals("USER", login.account().role());
            assertTrue(login.active());
            try (var connection = source.getConnection(); var statement = connection.prepareStatement(
                    "SELECT count(*) FROM transpormap_private.tm_account WHERE alias IN (?, ?)")) {
                statement.setString(1, "Primero-" + suffix);
                statement.setString(2, "Segundo-" + suffix);
                try (var result = statement.executeQuery()) {
                    assertTrue(result.next());
                    assertEquals(1, result.getInt(1));
                }
            }
        } finally { pool.shutdownNow(); }
    }

    private static boolean registerOnce(String email, String alias) {
        try {
            repo.register(email, alias, "synthetic-test-hash");
            return true;
        } catch (DataIntegrityViolationException conflict) {
            return false;
        }
    }

    @Test
    void aliasUpdateIsBoundToActiveIdentityAndCannotChangeSuspendedAccount() throws Exception {
        String issuer = AccountRepository.LOCAL_ISSUER;
        var created = repo.register(UUID.randomUUID() + "@example.invalid", "Nombre inicial", "synthetic-test-hash");
        String subject = created.id().toString();
        var updated=repo.updateAlias(issuer,subject,"Nuevo alias").orElseThrow();
        assertEquals(created.id(),updated.id());
        assertEquals("Nuevo alias",updated.alias());
        assertTrue(repo.updateAlias("https://other.example.test",subject,"No autorizado").isEmpty());
        try (var connection=source.getConnection(); var p=connection.prepareStatement("UPDATE transpormap_private.tm_account SET state='SUSPENDED' WHERE id=?")) {
            p.setObject(1,created.id()); p.executeUpdate();
        }
        assertTrue(repo.updateAlias(issuer,subject,"Alias prohibido").isEmpty());
    }
}
