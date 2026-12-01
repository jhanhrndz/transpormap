package com.jhandev.transpormap.alert.api;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import com.jhandev.transpormap.identity.AccountProfileService;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(controllers=ProfileController.class, properties="transpormap.api.enabled=true")
@Import(AlertControllerTest.TestSecurity.class)
class ProfileControllerTest {
    @Autowired MockMvc mvc;
    @MockitoBean AccountProfileService service;
    @MockitoBean JwtDecoder decoder;
    @Test void anonymousCannotReadProfile() throws Exception {
        mvc.perform(get("/v1/me")).andExpect(status().isUnauthorized());
    }
    @Test void activeAccountReadsProfile() throws Exception {
        when(service.me(any())).thenReturn(new AccountProfileService.Profile(UUID.randomUUID(), "Conductor", "user"));
        mvc.perform(get("/v1/me").with(jwt())).andExpect(status().isOk())
                .andExpect(jsonPath("$.alias").value("Conductor"))
                .andExpect(jsonPath("$.role").value("user"));
    }
    @Test void missingOrInactiveAccountIsForbidden() throws Exception {
        when(service.me(any())).thenThrow(new AccountProfileService.Forbidden());
        mvc.perform(get("/v1/me").with(jwt())).andExpect(status().isForbidden());
    }

    @Test void activeUserCanUpdateTheirAlias() throws Exception {
        when(service.updateAlias(any(),eq("Conductor Nuevo"))).thenReturn(
                new AccountProfileService.Profile(UUID.randomUUID(),"Conductor Nuevo","user"));
        mvc.perform(patch("/v1/me").with(jwt()).with(org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf())
                .contentType(MediaType.APPLICATION_JSON).content("{\"alias\":\"Conductor Nuevo\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.alias").value("Conductor Nuevo"));
    }

    @Test void invalidAliasIsRejectedBeforeServiceCall() throws Exception {
        mvc.perform(patch("/v1/me").with(jwt()).with(org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf())
                .contentType(MediaType.APPLICATION_JSON).content("{\"alias\":\" \"}"))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(service);
    }
}
