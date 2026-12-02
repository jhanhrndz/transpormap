package com.jhandev.transpormap.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jhandev.transpormap.alert.AlertPublished;
import com.jayway.jsonpath.JsonPath;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import java.sql.DriverManager;
import java.time.Instant;
import java.util.UUID;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockCookie;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.event.ApplicationEvents;
import org.springframework.test.context.event.RecordApplicationEvents;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@SpringBootTest(properties = {
        "transpormap.api.enabled=true",
        "transpormap.seed.enabled=true",
        "transpormap.auth.local.enabled=true",
        "transpormap.auth.active-kid=test",
        "transpormap.auth.cookie.secure=true"
})
@AutoConfigureMockMvc
@Testcontainers
@RecordApplicationEvents
class LocalAuthSecurityIT {
    @TempDir
    static Path seededPhotos;
    private static final String AUTH = "/v1/auth";
    private static final String REFRESH = AUTH + "/session/refresh";
    private static final String LOGOUT = AUTH + "/session/logout";
    private static final String MODERATION = "/v1/admin/moderation/reports";
    private static final String ALERT_EVENTS = "/v1/alerts/events";
    private static final String DRIVER = "transportista@demo.invalid";
    private static final String DEMO_PASSWORD = "RutaDemo-2026!";

    @Container
    private static final PostgreSQLContainer DATABASE = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis@sha256:b2379049e1d7623127ec61ba802a44706109bf91c23ec76b8f323888fd037ed9")
                    .asCompatibleSubstituteFor("postgres"));

    @DynamicPropertySource
    static void configuration(DynamicPropertyRegistry properties) throws Exception {
        String privateKey = new RSAKeyGenerator(2048).keyID("test").generate().toJSONString();
        properties.add("transpormap.auth.signing-jwk", () -> privateKey);
        properties.add("transpormap.db.url", DATABASE::getJdbcUrl);
        properties.add("transpormap.db.user", DATABASE::getUsername);
        properties.add("transpormap.db.password", DATABASE::getPassword);
        properties.add("transpormap.photos.directory", () -> seededPhotos.toString());
    }

    @Autowired
    private MockMvc mvc;
    @Autowired
    private ApplicationEvents events;

    @Test
    void exposesGeneratedApiAndRestrictsMetricsToAdministrators() throws Exception {
        mvc.perform(get("/v3/api-docs"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.openapi").exists())
                .andExpect(jsonPath("$.paths['/v1/alerts']").exists())
                .andExpect(jsonPath("$.paths['/v1/alerts/events']").exists())
                .andExpect(jsonPath("$.components.securitySchemes.bearerAuth.scheme").value("bearer"));
        mvc.perform(get("/swagger-ui/index.html")).andExpect(status().isOk());
        mvc.perform(get("/actuator/health")).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"));
        mvc.perform(get("/actuator/metrics")).andExpect(status().isUnauthorized());
        var driver = login(DRIVER, DEMO_PASSWORD);
        mvc.perform(get("/actuator/metrics").header(HttpHeaders.AUTHORIZATION, bearer(driver)))
                .andExpect(status().isForbidden());
        var moderator = login("moderador@demo.invalid", DEMO_PASSWORD);
        mvc.perform(get("/actuator/metrics").header(HttpHeaders.AUTHORIZATION, bearer(moderator)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.names").isArray());
    }

    @Test
    void announcesNewAlertsOverAnAuthenticatedStream() throws Exception {
        mvc.perform(get(ALERT_EVENTS).accept(MediaType.TEXT_EVENT_STREAM)).andExpect(status().isUnauthorized());
        String observer = bearer(register("stream-" + UUID.randomUUID() + "@demo.invalid"));
        String author = bearer(register("stream-author-" + UUID.randomUUID() + "@demo.invalid"));
        var stream = mvc.perform(get(ALERT_EVENTS).accept(MediaType.TEXT_EVENT_STREAM)
                        .header(HttpHeaders.AUTHORIZATION, observer))
                .andExpect(status().isOk()).andExpect(request().asyncStarted())
                .andExpect(content().contentTypeCompatibleWith(MediaType.TEXT_EVENT_STREAM))
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, "no-store, private"))
                .andReturn();
        assertThat(stream.getResponse().getContentAsString()).contains("event:ready\ndata:{}\n\n");
        UUID key = UUID.randomUUID();
        String body = alertBody(UUID.randomUUID(), 4.711, -74.072, "Tramo sintético");
        var created = mvc.perform(publish(author, key, body)).andExpect(status().isCreated()).andReturn();
        String id = JsonPath.read(created.getResponse().getContentAsString(), "$.id");
        awaitNotice(stream);
        assertThat(stream.getResponse().getContentAsString()).contains("event:alerts-changed\ndata:{}\n\n")
                .doesNotContain(id);
        mvc.perform(get("/v1/alerts/" + id).header(HttpHeaders.AUTHORIZATION, observer))
                .andExpect(status().isOk());
        mvc.perform(publish(author, key, body)).andExpect(status().isOk()).andExpect(jsonPath("$.id").value(id));
        assertThat(events.stream(AlertPublished.class)).hasSize(1);
    }

    private static void awaitNotice(MvcResult stream) throws Exception {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
        while (System.nanoTime() < deadline) {
            if (stream.getResponse().getContentAsString().contains("event:alerts-changed\n")) return;
            Thread.sleep(25);
        }
        throw new AssertionError("No llegó el aviso de alerta confirmada");
    }

    @Test
    void validatesColombianCoverageAndPersistsTheOptionalPlaceReference() throws Exception {
        String access = bearer(login(DRIVER, DEMO_PASSWORD));
        String outside = alertBody(UUID.randomUUID(), 9.93, -84.08, "Lado del puente");
        mvc.perform(publish(access, UUID.randomUUID(), outside))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("location_outside_colombia"));
        mvc.perform(publish(access, UUID.randomUUID(),
                        alertBody(UUID.randomUUID(), 4.711, -74.072, "x".repeat(121))))
                .andExpect(status().isBadRequest());

        UUID key = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        String reference = "Km 19, entrada al retorno";
        String body = alertBody(client, 4.711, -74.072, reference);
        var created = mvc.perform(publish(access, key, body)).andExpect(status().isCreated())
                .andExpect(jsonPath("$.placeReference").value(reference)).andReturn();
        String id = JsonPath.read(created.getResponse().getContentAsString(), "$.id");
        mvc.perform(get("/v1/alerts/" + id).header(HttpHeaders.AUTHORIZATION, access))
                .andExpect(status().isOk()).andExpect(jsonPath("$.placeReference").value(reference));
        mvc.perform(publish(access, key, body)).andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id));
        mvc.perform(publish(access, key, body.replace(reference, "Km 20, bajo el puente")))
                .andExpect(status().isConflict());
    }

    private static MockHttpServletRequestBuilder publish(String access, UUID key, String body) {
        return post("/v1/alerts").header(HttpHeaders.AUTHORIZATION, access)
                .header("Idempotency-Key", key.toString()).contentType(MediaType.APPLICATION_JSON).content(body);
    }

    private static String alertBody(UUID report, double latitude, double longitude, String reference) {
        return """
                {"clientReportId":"%s","title":"Reporte de integración","description":"Tramo sintetico con paso alternado.",
                 "category":"roadworks","impact":"partial","severity":"medium","observedAt":"%s","photoIntent":"none",
                 "location":{"latitude":%s,"longitude":%s},"placeReference":"%s"}
                """.formatted(report, Instant.now(), latitude, longitude, reference);
    }

    @Test
    void seededPortfolioHasEnoughAlertsAndServesAnIllustrativePhoto() throws Exception {
        try (var connection = DriverManager.getConnection(DATABASE.getJdbcUrl(), DATABASE.getUsername(), DATABASE.getPassword());
             var query = connection.createStatement();
             var rows = query.executeQuery("""
                     SELECT count(*) FROM transpormap_private.tm_alert
                     WHERE id::text LIKE '22000000-0000-4000-8000-%'
                     """)) {
            assertThat(rows.next()).isTrue();
            assertThat(rows.getInt(1)).isBetween(30, 50);
        }
        try (var connection = DriverManager.getConnection(DATABASE.getJdbcUrl(), DATABASE.getUsername(), DATABASE.getPassword());
             var query = connection.createStatement();
             var rows = query.executeQuery("""
                     SELECT count(*) FROM transpormap_private.tm_alert_photo p
                     JOIN transpormap_private.tm_alert a ON a.id=p.alert_id
                     WHERE a.id::text LIKE '22000000-0000-4000-8000-%' AND a.photo_intent='available'
                     """)) {
            assertThat(rows.next()).isTrue();
            assertThat(rows.getInt(1)).isGreaterThanOrEqualTo(18);
        }
        MvcResult driver = login(DRIVER, DEMO_PASSWORD);
        var photo = mvc.perform(get("/v1/alerts/22000000-0000-4000-8000-000000000001/photo")
                        .header(HttpHeaders.AUTHORIZATION, bearer(driver)))
                .andExpect(status().isOk()).andReturn().getResponse();
        assertThat(photo.getContentType()).isEqualTo(MediaType.IMAGE_JPEG_VALUE);
        assertThat(photo.getContentAsByteArray()).hasSizeGreaterThan(10_000);
        mvc.perform(get("/v1/alerts/22000000-0000-4000-8000-000000000004/photo")
                        .header(HttpHeaders.AUTHORIZATION, bearer(driver)))
                .andExpect(status().isOk())
                .andExpect(content().contentType(MediaType.IMAGE_JPEG));
    }

    @Test
    void authenticatesRealSeededUsersAndEnforcesModerationRole() throws Exception {
        mvc.perform(get("/v1/me")).andExpect(status().isUnauthorized());
        mvc.perform(get(MODERATION)).andExpect(status().isUnauthorized());
        MvcResult driver = login(DRIVER, DEMO_PASSWORD);
        mvc.perform(get("/v1/me").header(HttpHeaders.AUTHORIZATION, bearer(driver))).andExpect(status().isOk());
        mvc.perform(get(MODERATION).header(HttpHeaders.AUTHORIZATION, bearer(driver))).andExpect(status().isForbidden());
        MvcResult moderator = login("moderador@demo.invalid", DEMO_PASSWORD);
        mvc.perform(get(MODERATION).header(HttpHeaders.AUTHORIZATION, bearer(moderator))).andExpect(status().isOk());
    }

    @Test
    void anonymousSessionChecksNeverConsumeTheRefreshLimit() throws Exception {
        for (int index = 0; index < 30; index++) {
            mvc.perform(protectedPost(REFRESH))
                    .andExpect(status().isUnauthorized());
        }
        MockCookie cookie = refreshCookie(login(DRIVER, DEMO_PASSWORD));
        mvc.perform(protectedPost(REFRESH).cookie(cookie))
                .andExpect(status().isOk());
    }

    @Test
    void loginReturnsTheSameResponseForUnknownEmailAndWrongPassword() throws Exception {
        var unknown = mvc.perform(loginRequest("absent@demo.invalid", "not-the-password"))
                .andExpect(status().isUnauthorized()).andReturn().getResponse();
        var wrongPassword = mvc.perform(loginRequest(DRIVER, "not-the-password"))
                .andExpect(status().isUnauthorized()).andReturn().getResponse();
        assertThat(unknown.getContentAsString()).isEqualTo(wrongPassword.getContentAsString());
        assertThat(unknown.getHeader(HttpHeaders.SET_COOKIE)).isNull();
        assertThat(wrongPassword.getHeader(HttpHeaders.SET_COOKIE)).isNull();
    }

    @Test
    void csrfIsRequiredAndReusingAnOldRefreshRevokesTheFamily() throws Exception {
        MvcResult login = login(DRIVER, DEMO_PASSWORD);
        MockCookie first = refreshCookie(login);
        assertThat(first.isHttpOnly()).isTrue();
        assertThat(first.getSecure()).isTrue();
        assertThat(first.getSameSite()).isEqualTo("Strict");
        assertThat(first.getPath()).isEqualTo(AUTH + "/session");
        assertThat(first.getDomain()).isNull();
        assertThat(first.getMaxAge()).isPositive().isLessThanOrEqualTo(86_400);
        mvc.perform(post(REFRESH).cookie(first)).andExpect(status().isForbidden());

        MvcResult rotated = mvc.perform(protectedPost(REFRESH).cookie(first))
                .andExpect(status().isOk()).andReturn();
        MockCookie current = refreshCookie(rotated);
        assertThat(current.getValue()).isNotEqualTo(first.getValue());
        mvc.perform(protectedPost(REFRESH).cookie(first)).andExpect(status().isUnauthorized());
        mvc.perform(protectedPost(REFRESH).cookie(current)).andExpect(status().isUnauthorized());
    }

    @Test
    void logoutClearsCookieAndRevokesTheCurrentRefresh() throws Exception {
        MvcResult authenticated = login(DRIVER, DEMO_PASSWORD);
        MockCookie current = refreshCookie(authenticated);
        mvc.perform(post(LOGOUT).cookie(current)).andExpect(status().isForbidden());
        MvcResult logout = mvc.perform(protectedPost(LOGOUT).cookie(current))
                .andExpect(status().isNoContent()).andReturn();
        MockCookie cleared = refreshCookie(logout);
        assertThat(cleared.getMaxAge()).isZero();
        assertThat(cleared.getPath()).isEqualTo(current.getPath());
        mvc.perform(protectedPost(REFRESH).cookie(current)).andExpect(status().isUnauthorized());
        mvc.perform(get("/v1/me").header(HttpHeaders.AUTHORIZATION, bearer(authenticated)))
                .andExpect(status().isOk());
    }

    @Test
    void registrationPersistsAnArgon2idCredentialAndTheAccountCanLogIn() throws Exception {
        String email = "registered-driver@demo.invalid";
        register(email);
        MvcResult authenticated = login(email, DEMO_PASSWORD);
        mvc.perform(get("/v1/me").header(HttpHeaders.AUTHORIZATION, bearer(authenticated)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.role").value("user"));
        try (var connection = DriverManager.getConnection(DATABASE.getJdbcUrl(), DATABASE.getUsername(), DATABASE.getPassword());
             var statement = connection.prepareStatement("""
                     SELECT password_hash FROM transpormap_private.tm_local_credential WHERE email = ?
                     """)) {
            statement.setString(1, email);
            try (var credential = statement.executeQuery()) {
                assertThat(credential.next()).isTrue();
                assertThat(credential.getString("password_hash").startsWith("$argon2id$"))
                        .as("registration stores an Argon2id hash").isTrue();
            }
        }
    }

    @Test
    void registeredUserGetsRoleFromTheDatabaseOnRefresh() throws Exception {
        String email = "new-driver@demo.invalid";
        MvcResult registered = register(email);
        mvc.perform(get(MODERATION).header(HttpHeaders.AUTHORIZATION, bearer(registered)))
                .andExpect(status().isForbidden());
        try (var connection = DriverManager.getConnection(DATABASE.getJdbcUrl(), DATABASE.getUsername(), DATABASE.getPassword());
             var statement = connection.prepareStatement("""
                     UPDATE transpormap_private.tm_account SET role = 'ADMIN'
                     WHERE id = (SELECT account_id FROM transpormap_private.tm_local_credential WHERE email = ?)
                     """)) {
            statement.setString(1, email);
            assertThat(statement.executeUpdate()).isEqualTo(1);
        }
        MvcResult renewed = mvc.perform(protectedPost(REFRESH).cookie(refreshCookie(registered)))
                .andExpect(status().isOk()).andReturn();
        mvc.perform(get(MODERATION).header(HttpHeaders.AUTHORIZATION, bearer(renewed))).andExpect(status().isOk());
    }

    @Test
    void suspendingAnAccountRevokesEveryRefreshFamilyAndRejectsLogin() throws Exception {
        String email = "suspended-" + UUID.randomUUID() + "@demo.invalid";
        MvcResult first = register(email);
        MvcResult second = login(email, DEMO_PASSWORD);
        String access = bearer(first);
        MvcResult profile = mvc.perform(get("/v1/me").header(HttpHeaders.AUTHORIZATION, access))
                .andExpect(status().isOk()).andReturn();
        String accountId = JsonPath.read(profile.getResponse().getContentAsString(), "$.id");
        String moderator = bearer(login("moderador@demo.invalid", DEMO_PASSWORD));

        var stream = mvc.perform(get(ALERT_EVENTS).header(HttpHeaders.AUTHORIZATION, access))
                .andExpect(status().isOk()).andExpect(request().asyncStarted()).andReturn();
        for (int index = 1; index < 4; index++) {
            mvc.perform(get(ALERT_EVENTS).header(HttpHeaders.AUTHORIZATION, access))
                    .andExpect(status().isOk()).andExpect(request().asyncStarted());
        }
        mvc.perform(get(ALERT_EVENTS).accept(MediaType.TEXT_EVENT_STREAM).header(HttpHeaders.AUTHORIZATION, access))
                .andExpect(status().isTooManyRequests()).andExpect(header().string(HttpHeaders.RETRY_AFTER, "15"));

        decide(moderator, "ACCOUNT", accountId, "SUSPEND");
        assertThat(stream.getAsyncResult(5000)).isNull();
        mvc.perform(get(ALERT_EVENTS).accept(MediaType.TEXT_EVENT_STREAM).header(HttpHeaders.AUTHORIZATION, access))
                .andExpect(status().isForbidden());
        mvc.perform(loginRequest(email, DEMO_PASSWORD)).andExpect(status().isUnauthorized());
        mvc.perform(protectedPost(REFRESH).cookie(refreshCookie(first))).andExpect(status().isUnauthorized());
        mvc.perform(protectedPost(REFRESH).cookie(refreshCookie(second))).andExpect(status().isUnauthorized());

        decide(moderator, "ACCOUNT", accountId, "REACTIVATE");
        mvc.perform(protectedPost(REFRESH).cookie(refreshCookie(first))).andExpect(status().isUnauthorized());
        mvc.perform(protectedPost(REFRESH).cookie(refreshCookie(second))).andExpect(status().isUnauthorized());
        login(email, DEMO_PASSWORD);
    }

    @Test
    void suspensionSerializesWithLoginAndRotation() throws Exception {
        String email = "race-" + UUID.randomUUID() + "@demo.invalid";
        MvcResult registered = register(email);
        String moderator = bearer(login("moderador@demo.invalid", DEMO_PASSWORD));
        MvcResult profile = mvc.perform(get("/v1/me").header(HttpHeaders.AUTHORIZATION, bearer(registered)))
                .andExpect(status().isOk()).andReturn();
        UUID target = UUID.fromString(JsonPath.read(profile.getResponse().getContentAsString(), "$.id"));
        var login = loginRequest(email, DEMO_PASSWORD);
        var rotation = protectedPost(REFRESH).cookie(refreshCookie(registered));
        var start = new CyclicBarrier(3);
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            List<Callable<Integer>> requests = List.of(
                    () -> { start.await(5, TimeUnit.SECONDS); return mvc.perform(login).andReturn().getResponse().getStatus(); },
                    () -> { start.await(5, TimeUnit.SECONDS); return mvc.perform(rotation).andReturn().getResponse().getStatus(); },
                    () -> { start.await(5, TimeUnit.SECONDS); decide(moderator, "ACCOUNT", target.toString(), "SUSPEND"); return 204; });
            var replies = executor.invokeAll(requests, 20, TimeUnit.SECONDS);
            assertThat(replies.get(0).get()).isIn(200, 401);
            assertThat(replies.get(1).get()).isIn(200, 401);
            assertThat(replies.get(2).get()).isEqualTo(204);
        }
        try (var connection = DriverManager.getConnection(DATABASE.getJdbcUrl(), DATABASE.getUsername(), DATABASE.getPassword());
             var query = connection.prepareStatement("""
                     SELECT count(*) FROM transpormap_private.tm_refresh_session
                     WHERE account_id = ? AND revoked_at IS NULL
                     """)) {
            query.setObject(1, target);
            try (var rows = query.executeQuery()) {
                assertThat(rows.next()).isTrue();
                assertThat(rows.getInt(1)).isZero();
            }
        }
    }

    @Test
    void hiddenAlertAndEvidenceAreVisibleOnlyToModerators() throws Exception {
        String alertId = "22000000-0000-4000-8000-000000000001";
        String driver = bearer(login(DRIVER, DEMO_PASSWORD));
        String moderator = bearer(login("moderador@demo.invalid", DEMO_PASSWORD));
        String alert = "/v1/alerts/" + alertId;
        decide(moderator, "ALERT", alertId, "HIDE");
        try {
            mvc.perform(get(alert).header(HttpHeaders.AUTHORIZATION, driver)).andExpect(status().isNotFound());
            mvc.perform(get(alert + "/photo").header(HttpHeaders.AUTHORIZATION, driver)).andExpect(status().isNotFound());
            mvc.perform(get(alert).header(HttpHeaders.AUTHORIZATION, moderator))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.hidden").value(true));
            mvc.perform(get(alert + "/photo").header(HttpHeaders.AUTHORIZATION, moderator)).andExpect(status().isOk());

            for (String access : List.of(driver, moderator)) {
                MvcResult result = mvc.perform(post("/v1/alerts/map").header(HttpHeaders.AUTHORIZATION, access)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("""
                                        {"bounds":{"south":-6,"west":-82,"north":15,"east":-64}}
                                        """))
                        .andExpect(status().isOk()).andReturn();
                List<String> ids = JsonPath.read(result.getResponse().getContentAsString(), "$.items[*].id");
                assertThat(ids.contains(alertId)).isEqualTo(access.equals(moderator));
            }
        } finally {
            decide(moderator, "ALERT", alertId, "RESTORE");
        }
    }

    private void decide(String moderator, String type, String target, String action) throws Exception {
        mvc.perform(post("/v1/admin/moderation/decisions").header(HttpHeaders.AUTHORIZATION, moderator)
                        .contentType(MediaType.APPLICATION_JSON).content("""
                                {"targetType":"%s","targetId":"%s","action":"%s","reason":"Prueba de moderación"}
                                """.formatted(type, target, action)))
                .andExpect(status().isNoContent());
    }

    @Test
    void simultaneousRefreshesRotateOnceAndRevokeTheFamilyOnReuse() throws Exception {
        MockCookie original = refreshCookie(login(DRIVER, DEMO_PASSWORD));
        var requests = List.of(protectedPost(REFRESH).cookie(original), protectedPost(REFRESH).cookie(original));
        var start = new CyclicBarrier(2);
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            List<Callable<MvcResult>> tasks = requests.stream().<Callable<MvcResult>>map(request -> () -> {
                start.await(5, TimeUnit.SECONDS);
                return mvc.perform(request).andReturn();
            }).toList();
            var results = executor.invokeAll(tasks, 15, TimeUnit.SECONDS);
            MvcResult first = results.getFirst().get();
            MvcResult second = results.getLast().get();
            assertThat(List.of(first.getResponse().getStatus(), second.getResponse().getStatus()))
                    .containsExactlyInAnyOrder(200, 401);
            MvcResult successful = first.getResponse().getStatus() == 200 ? first : second;
            mvc.perform(protectedPost(REFRESH).cookie(refreshCookie(successful)))
                    .andExpect(status().isUnauthorized());
        }
    }

    private MvcResult login(String email, String password) throws Exception {
        return mvc.perform(loginRequest(email, password))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, "no-store"))
                .andExpect(jsonPath("$.expiresIn").value(300))
                .andExpect(jsonPath("$.tokenType").value("Bearer"))
                .andReturn();
    }

    private MvcResult register(String email) throws Exception {
        return mvc.perform(protectedPost(AUTH + "/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"%s","password":"%s","alias":"New driver"}
                                """.formatted(email, DEMO_PASSWORD)))
                .andExpect(status().isCreated()).andReturn();
    }

    private MockHttpServletRequestBuilder loginRequest(String email, String password) throws Exception {
        return protectedPost(AUTH + "/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"email":"%s","password":"%s"}
                        """.formatted(email, password));
    }

    private MockHttpServletRequestBuilder protectedPost(String path) throws Exception {
        MvcResult csrf = mvc.perform(get(AUTH + "/csrf")).andExpect(status().isOk()).andReturn();
        String body = csrf.getResponse().getContentAsString();
        String headerName = JsonPath.read(body, "$.headerName");
        String token = JsonPath.read(body, "$.token");
        MockCookie cookie = MockCookie.parse(csrf.getResponse().getHeaders(HttpHeaders.SET_COOKIE).stream()
                .filter(value -> value.startsWith("XSRF-TOKEN=")).findFirst().orElseThrow());
        return post(path).cookie(cookie).header(headerName, token);
    }

    private static String bearer(MvcResult result) throws Exception {
        String token = JsonPath.read(result.getResponse().getContentAsString(), "$.accessToken");
        return "Bearer " + token;
    }

    private static MockCookie refreshCookie(MvcResult result) {
        return MockCookie.parse(result.getResponse().getHeaders(HttpHeaders.SET_COOKIE).stream()
                .filter(value -> value.startsWith("tm_refresh=")).findFirst().orElseThrow());
    }
}
