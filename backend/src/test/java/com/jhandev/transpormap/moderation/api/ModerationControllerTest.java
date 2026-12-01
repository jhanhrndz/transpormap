package com.jhandev.transpormap.moderation.api;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jhandev.transpormap.moderation.ModerationRepository;
import com.jhandev.transpormap.moderation.ModerationRules;
import com.jhandev.transpormap.moderation.ModerationService;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(controllers = ModerationController.class, properties = "transpormap.api.enabled=true")
@Import(ModerationControllerTest.TestSecurity.class)
class ModerationControllerTest {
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
    void authenticatedDriverCanSubmitAValidatedAbuseReport() throws Exception {
        when(service.report(any(), eq(ModerationRules.TargetType.ALERT), eq(TARGET), eq("Peligro no señalado")))
                .thenReturn(new ModerationRepository.ReportReceipt(REPORT, true));

        mvc.perform(post("/v1/moderation/reports").with(jwt()).contentType("application/json")
                        .content("{\"targetType\":\"ALERT\",\"targetId\":\"" + TARGET
                                + "\",\"reason\":\"Peligro no señalado\"}"))
                .andExpect(status().isCreated()).andExpect(header().string("Cache-Control", "private, no-store"))
                .andExpect(jsonPath("$.id").value(REPORT.toString()));
        verify(service).report(any(), eq(ModerationRules.TargetType.ALERT), eq(TARGET), eq("Peligro no señalado"));
    }

    @Test
    void duplicateReportReplayDoesNotLookLikeANewCreation() throws Exception {
        when(service.report(any(), eq(ModerationRules.TargetType.ALERT), eq(TARGET), eq("Peligro no señalado")))
                .thenReturn(new ModerationRepository.ReportReceipt(REPORT, false));

        mvc.perform(post("/v1/moderation/reports").with(jwt()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"targetType\":\"ALERT\",\"targetId\":\"" + TARGET
                                + "\",\"reason\":\"Peligro no señalado\"}"))
                .andExpect(status().isOk());
    }

    @Test
    void rejectsAnonymousAndInvalidReportsBeforeCallingService() throws Exception {
        mvc.perform(post("/v1/moderation/reports").contentType("application/json")
                        .content("{\"targetType\":\"ALERT\",\"targetId\":\"" + TARGET + "\",\"reason\":\"Spam\"}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/v1/moderation/reports").with(jwt()).contentType("application/json")
                        .content("{\"targetType\":\"ALERT\",\"targetId\":\"" + TARGET + "\",\"reason\":\" \"}"))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(service);
    }
}
