package com.jhandev.transpormap.moderation.api;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;

import com.jhandev.transpormap.moderation.ModerationRules;
import com.jhandev.transpormap.moderation.ModerationService;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(controllers = ModerationAdminController.class, properties = "transpormap.api.enabled=true")
@Import(ModerationAdminControllerTest.TestSecurity.class)
class ModerationAdminControllerTest {
    private static final UUID TARGET = UUID.fromString("d4953880-58ce-42e6-8e41-c1cd14827b5f");
    private static final UUID REPORT = UUID.fromString("a44f02e0-f890-463a-a635-f21f5ad60248");

    @Autowired MockMvc mvc;
    @MockitoBean ModerationService service;
    @MockitoBean JwtDecoder decoder;

    @TestConfiguration
    static class TestSecurity {
        @Bean SecurityFilterChain testSecurity(HttpSecurity http) throws Exception {
            return http.csrf(csrf -> csrf.disable()).authorizeHttpRequests(auth -> auth.anyRequest().authenticated())
                    .oauth2ResourceServer(oauth -> oauth.jwt(jwt -> {})).build();
        }
    }

    @Test
    void routesAuthenticatedAdminOperationsThroughService() throws Exception {
        mvc.perform(get("/v1/admin/moderation/reports").with(jwt()))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "private, no-store"));
        mvc.perform(get("/v1/admin/moderation/decisions").with(jwt()).queryParam("limit", "25"))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "private, no-store"));
        mvc.perform(post("/v1/admin/moderation/decisions").with(jwt()).contentType("application/json")
                        .content("{\"targetType\":\"ALERT\",\"targetId\":\"" + TARGET
                                + "\",\"reportId\":\"" + REPORT
                                + "\",\"action\":\"HIDE\",\"reason\":\"Revisado\"}"))
                .andExpect(status().isNoContent());
        verify(service).openReports(any(), eq(50));
        verify(service).decisions(any(), eq(25));
        verify(service).decide(any(), eq(ModerationRules.TargetType.ALERT), eq(TARGET), eq(REPORT),
                eq(ModerationRules.Action.HIDE), eq("Revisado"));
    }

    @Test
    void exposesPrivateNoStoreModerationDecisionHistoryToAuthenticatedAdministrators() throws Exception {
        mvc.perform(get("/v1/admin/moderation/decisions").with(jwt()).queryParam("limit", "25"))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "private, no-store"));
    }

    @Test
    void rejectsAnonymousAndInvalidAdministrativeDecisions() throws Exception {
        mvc.perform(get("/v1/admin/moderation/reports")).andExpect(status().isUnauthorized());
        mvc.perform(get("/v1/admin/moderation/reports").with(jwt()).queryParam("limit", "101"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/v1/admin/moderation/decisions").with(jwt()).contentType("application/json")
                        .content("{\"targetType\":\"ALERT\",\"targetId\":\"" + TARGET
                                + "\",\"action\":\"SUSPEND\",\"reason\":\" \"}"))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(service);
    }
}
