package com.jhandev.transpormap.moderation.api;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;

import com.jhandev.transpormap.moderation.ModerationRepository;
import com.jhandev.transpormap.moderation.ModerationRules;
import com.jhandev.transpormap.moderation.ModerationService;
import com.jhandev.transpormap.alert.api.AlertApplicationService;
import java.time.Instant;
import java.util.List;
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
    @MockitoBean AlertApplicationService alerts;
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
        verify(service).queue(any(), eq("open"), eq(null), eq(null), eq(50));
        verify(service).history(any(), eq(null), eq(null), eq(25));
        verify(service).decide(any(), eq(ModerationRules.TargetType.ALERT), eq(TARGET), eq(REPORT),
                eq(ModerationRules.Action.HIDE), eq("Revisado"));
    }

    @Test
    void publishesTheQueueAndDetailContractsWithoutInternalFields() throws Exception {
        var target = new ModerationRules.Target(ModerationRules.TargetType.ACCOUNT, TARGET, TARGET);
        var report = new ModerationRepository.QueueReport(REPORT, UUID.randomUUID(), "Denunciante",
                target, "Cuenta informada", "Revisar", Instant.parse("2026-11-29T13:00:00Z"), "open");
        when(service.queue(any(), eq("resolved"), eq("puente"), eq("cursor-demo"), eq(10)))
                .thenReturn(new ModerationService.QueuePage(List.of(report), "siguiente", 2));
        var owner = new ModerationRepository.ReportOwner(TARGET, "Cuenta informada", "USER", "ACTIVE");
        when(service.reportDetail(any(), eq(REPORT))).thenReturn(new ModerationService.QueueDetail(
                new ModerationRepository.QueueRow(report, owner, false, true), null,
                List.of(ModerationRules.Action.SUSPEND, ModerationRules.Action.DISMISS)));

        mvc.perform(get("/v1/admin/moderation/reports").with(jwt()).queryParam("state", "resolved")
                        .queryParam("search", "puente").queryParam("cursor", "cursor-demo").queryParam("limit", "10"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].reporterAlias").value("Denunciante"))
                .andExpect(jsonPath("$.nextCursor").value("siguiente"))
                .andExpect(jsonPath("$.total").value(2));
        mvc.perform(get("/v1/admin/moderation/reports/" + REPORT).with(jwt()))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "private, no-store"))
                .andExpect(jsonPath("$.report.id").value(REPORT.toString()))
                .andExpect(jsonPath("$.owner.alias").value("Cuenta informada"))
                .andExpect(jsonPath("$.allowedActions[1]").value("DISMISS"))
                .andExpect(jsonPath("$.owner.email").doesNotExist())
                .andExpect(jsonPath("$.row").doesNotExist());
        verifyNoInteractions(alerts);
    }

    @Test
    void exposesPrivateNoStoreModerationDecisionHistoryToAuthenticatedAdministrators() throws Exception {
        mvc.perform(get("/v1/admin/moderation/decisions").with(jwt()).queryParam("limit", "25"))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "private, no-store"));
    }

    @Test
    void describesTheCurrentStateOfAnAdministrativeConflict() throws Exception {
        doThrow(new ModerationRepository.Conflict("REPORT_ALREADY_RESOLVED",
                "El reporte ya fue resuelto. Consulta la decisión registrada.", "resolved"))
                .when(service).decide(any(), eq(ModerationRules.TargetType.ALERT), eq(TARGET), eq(REPORT),
                        eq(ModerationRules.Action.HIDE), eq("Revisado"));

        mvc.perform(post("/v1/admin/moderation/decisions").with(jwt()).contentType("application/json")
                        .content("{\"targetType\":\"ALERT\",\"targetId\":\"" + TARGET
                                + "\",\"reportId\":\"" + REPORT
                                + "\",\"action\":\"HIDE\",\"reason\":\"Revisado\"}"))
                .andExpect(status().isConflict())
                .andExpect(header().string("Content-Type", "application/problem+json"))
                .andExpect(header().string("Cache-Control", "private, no-store"))
                .andExpect(jsonPath("$.code").value("REPORT_ALREADY_RESOLVED"))
                .andExpect(jsonPath("$.currentState").value("resolved"))
                .andExpect(jsonPath("$.detail").value("El reporte ya fue resuelto. Consulta la decisión registrada."));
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
