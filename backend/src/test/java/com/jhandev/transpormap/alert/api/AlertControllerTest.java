package com.jhandev.transpormap.alert.api;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;

import com.jhandev.transpormap.alert.persistence.AlertRepository;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(controllers=AlertController.class, properties="transpormap.api.enabled=true")
@Import(AlertControllerTest.TestSecurity.class)
class AlertControllerTest {
    private static final String ALARM_BODY = """
            {"clientReportId":"4c5208fa-1cbd-4fa7-aec9-2c306c408f78","title":"Cierre de prueba",
             "description":"Cierre total por obras.","category":"full_closure","impact":"closed",
             "severity":"high","location":{"latitude":10.99,"longitude":-74.8},
             "observedAt":"2026-01-02T09:30:00-05:00","photoIntent":"none"}
            """;
    @Autowired MockMvc mvc;
    @MockitoBean AlertApplicationService service;
    @MockitoBean JwtDecoder decoder;

    @TestConfiguration
    static class TestSecurity {
        @Bean SecurityFilterChain testSecurity(HttpSecurity http) throws Exception {
            return http.authorizeHttpRequests(auth -> auth.anyRequest().authenticated())
                    .cors(cors -> cors.configurationSource(new AlertApiConfiguration().corsConfigurationSource("https://demo.example.test,http://localhost:5173")))
                    .oauth2ResourceServer(oauth -> oauth.jwt(jwt -> {})).build();
        }
    }
    @Test void anonymousCannotRead() throws Exception {
        mvc.perform(get("/v1/alerts")).andExpect(status().isUnauthorized());
        verifyNoInteractions(service);
    }
    @Test void closureDistinguishesMissingAuthorizationAndExpiredAlert() throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/v1/alerts/{id}/closure", id).with(csrf())).andExpect(status().isUnauthorized());
        verifyNoInteractions(service);

        when(service.close(any(), eq(id))).thenThrow(new AlertRepository.ClosureForbidden(),
                new AlertRepository.ClosureExpired(), new AlertApplicationService.NotFound());
        mvc.perform(put("/v1/alerts/{id}/closure", id).with(jwt()).with(csrf()))
                .andExpect(status().isForbidden());
        mvc.perform(put("/v1/alerts/{id}/closure", id).with(jwt()).with(csrf()))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("alert_already_expired"));
        mvc.perform(put("/v1/alerts/{id}/closure", id).with(jwt()).with(csrf()))
                .andExpect(status().isNotFound());
    }
    @Test void reputationIsPrivateAndRequiresAuthentication() throws Exception {
        mvc.perform(get("/v1/me/reputation")).andExpect(status().isUnauthorized());
        verifyNoInteractions(service);
        when(service.reputation(any())).thenReturn(new AlertApplicationService.Reputation(2));
        mvc.perform(get("/v1/me/reputation").with(jwt()))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store, private"))
                .andExpect(jsonPath("$.confirmedAlerts").value(2));
    }
    @Test void unknownOrSuspendedAccountIsForbidden() throws Exception {
        when(service.list(any(),eq(20),isNull())).thenThrow(new AlertApplicationService.Forbidden());
        mvc.perform(get("/v1/alerts").with(jwt())).andExpect(status().isForbidden());
    }
    @Test void unsupportedFiltersAreRejected() throws Exception {
        mvc.perform(get("/v1/alerts?unsupported=active").with(jwt())).andExpect(status().isBadRequest());
        verifyNoInteractions(service);
    }
    @Test void acceptsPreflightOnlyForConfiguredOrigin() throws Exception {
        mvc.perform(options("/v1/alerts").header("Origin","https://demo.example.test")
                .header("Access-Control-Request-Method","POST")
                .header("Access-Control-Request-Headers","authorization,content-type,idempotency-key"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin","https://demo.example.test"));
        mvc.perform(options("/v1/alerts").header("Origin","https://evil.example.test")
                .header("Access-Control-Request-Method","POST"))
                .andExpect(status().isForbidden());
    }
    @Test void acceptsConfirmationPreflightForConfiguredOrigin() throws Exception {
        for (String method : new String[]{"PUT", "DELETE"}) {
            mvc.perform(options("/v1/alerts/00000000-0000-0000-0000-000000000001/confirmation")
                    .header("Origin", "https://demo.example.test")
                    .header("Access-Control-Request-Method", method)
                    .header("Access-Control-Request-Headers", "authorization,content-type"))
                    .andExpect(status().isOk());
        }
    }
    @Test void acceptsAliasPatchPreflightForConfiguredOrigin() throws Exception {
        mvc.perform(options("/v1/me").header("Origin", "https://demo.example.test")
                .header("Access-Control-Request-Method", "PATCH")
                .header("Access-Control-Request-Headers", "authorization,content-type"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "https://demo.example.test"));
        mvc.perform(options("/v1/me").header("Origin", "https://evil.example.test")
                .header("Access-Control-Request-Method", "PATCH"))
                .andExpect(status().isForbidden());
    }
    @Test void rejectsInsecureOrWildcardOrigins() {
        var config=new AlertApiConfiguration();
        for (String origin : new String[] {"*", "http://example.test", "https://example.test/path", "null", ""}) {
            assertThrows(IllegalArgumentException.class, () -> config.corsConfigurationSource(origin));
        }
    }

    @Test void ownHistoryRequiresAuthenticationAndDoesNotCacheTheResponse() throws Exception {
        mvc.perform(get("/v1/me/alerts")).andExpect(status().isUnauthorized());
        verifyNoInteractions(service);
        when(service.listOwn(any(), eq(20), isNull())).thenReturn(new AlertApplicationService.Page(List.of(), null, 0));
        mvc.perform(get("/v1/me/alerts").with(jwt()))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store, private"))
                .andExpect(jsonPath("$.items").isEmpty())
                .andExpect(jsonPath("$.total").value(0));
        when(service.listOwn(any(), eq(4), eq("foreign"))).thenThrow(new IllegalArgumentException());
        mvc.perform(get("/v1/me/alerts?limit=4&cursor=foreign").with(jwt()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400));
        when(service.listOwn(any(), eq(20), isNull())).thenThrow(new AlertRepository.Unavailable());
        mvc.perform(get("/v1/me/alerts").with(jwt())).andExpect(status().isForbidden());
    }

    @Test void publicationDistinguishesNewReplayAndConflictResponses() throws Exception {
        when(service.create(any(), eq("synthetic-publish-key-0001"), any()))
                .thenReturn(new AlertApplicationService.Created(null, true),
                        new AlertApplicationService.Created(null, false))
                .thenThrow(new AlertRepository.Conflict());
        var request = post("/v1/alerts").with(jwt()).header("Idempotency-Key", "synthetic-publish-key-0001")
                .contentType("application/json").content(ALARM_BODY);
        mvc.perform(request).andExpect(status().isCreated());
        mvc.perform(request).andExpect(status().isOk());
        mvc.perform(post("/v1/alerts").with(jwt()).header("Idempotency-Key", "synthetic-publish-key-0001")
                        .contentType("application/json").content(ALARM_BODY.replace("Cierre de prueba", "Cierre diferente")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.status").value(409));
    }

    @Test void publicationRateLimitIsExplicitAndProvidesRetryAfter() throws Exception {
        when(service.create(any(), anyString(), any())).thenThrow(new com.jhandev.transpormap.alert.persistence.AlertRepository.RateLimited(73));
        mvc.perform(post("/v1/alerts").with(jwt()).header("Idempotency-Key", "synthetic-publish-key-0001")
                        .contentType("application/json").content(ALARM_BODY))
                .andExpect(status().isTooManyRequests()).andExpect(header().string("Retry-After", "73"));
    }
}
