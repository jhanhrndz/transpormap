package com.jhandev.transpormap.alert.api;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.jhandev.transpormap.alert.ConfirmationRules;
import com.jhandev.transpormap.alert.persistence.JdbcConfirmationRepository;
import java.time.Instant;
import java.util.UUID;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(controllers=ConfirmationController.class,properties="transpormap.api.enabled=true")
@Import(ConfirmationControllerTest.TestSecurity.class)
class ConfirmationControllerTest {
    private static final UUID ID=UUID.fromString("b83bdbd4-a155-472a-8d43-e0e8add98d74");
    @Autowired MockMvc mvc;
    @MockitoBean ConfirmationService service;
    @MockitoBean JwtDecoder decoder;

    @TestConfiguration
    static class TestSecurity {
        @Bean SecurityFilterChain testSecurity(HttpSecurity http) throws Exception {
            return http.csrf(csrf -> csrf.disable()).authorizeHttpRequests(auth -> auth.anyRequest().authenticated())
                    .oauth2ResourceServer(oauth -> oauth.jwt(jwt -> {})).build();
        }
    }

    @Test void putReturnsConfirmation() throws Exception {
        when(service.put(any(),eq(ID),eq(ConfirmationRules.Choice.STILL_ACTIVE)))
                .thenReturn(new ConfirmationRules.Confirmation(ConfirmationRules.Choice.STILL_ACTIVE,Instant.parse("2026-01-01T12:00:00Z")));
        mvc.perform(put("/v1/alerts/"+ID+"/confirmation").with(jwt()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"value\":\"still_active\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.value").value("still_active"));
    }

    @Test void invalidChoiceIsRejected() throws Exception {
        mvc.perform(put("/v1/alerts/"+ID+"/confirmation").with(jwt()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"value\":\"invalid\"}"))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(service);
    }

    @Test void deleteReturnsNoContent() throws Exception {
        mvc.perform(delete("/v1/alerts/"+ID+"/confirmation").with(jwt())).andExpect(status().isNoContent());
        verify(service).delete(any(),eq(ID));
    }
    @Test void ownConfirmationIsPrivateAndCanBeAbsent() throws Exception {
        var at=Instant.parse("2026-01-01T12:00:00Z");
        when(service.findMine(any(),eq(ID))).thenReturn(new JdbcConfirmationRepository.Mine(true,Optional.empty()),
                new JdbcConfirmationRepository.Mine(false,Optional.of(new ConfirmationRules.Confirmation(ConfirmationRules.Choice.NO_LONGER_ACTIVE,at))));
        mvc.perform(get("/v1/alerts/"+ID+"/confirmation/me").with(jwt()))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control","private, no-store"))
                .andExpect(content().json("{\"confirmation\":null,\"isAuthor\":true}"));
        mvc.perform(get("/v1/alerts/"+ID+"/confirmation/me").with(jwt()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.isAuthor").value(false))
                .andExpect(jsonPath("$.confirmation.value").value("no_longer_active"));
    }

    @Test void anonymousCannotPut() throws Exception {
        mvc.perform(put("/v1/alerts/"+ID+"/confirmation").contentType(MediaType.APPLICATION_JSON)
                .content("{\"value\":\"still_active\"}"))
                .andExpect(status().isUnauthorized());
        verifyNoInteractions(service);
    }

    @Test void suspendedAccountAndUnavailableAlertAreNotExposed() throws Exception {
        when(service.put(any(),eq(ID),any())).thenThrow(new JdbcConfirmationRepository.Forbidden());
        mvc.perform(put("/v1/alerts/"+ID+"/confirmation").with(jwt()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"value\":\"still_active\"}")).andExpect(status().isForbidden());
        doThrow(new JdbcConfirmationRepository.NotFound()).when(service).delete(any(),eq(ID));
        mvc.perform(delete("/v1/alerts/"+ID+"/confirmation").with(jwt())).andExpect(status().isNotFound());
    }
}
