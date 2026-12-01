package com.jhandev.transpormap.alert.api;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.util.List;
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

@WebMvcTest(controllers=NearbyAlertController.class,properties="transpormap.api.enabled=true")
@Import(NearbyAlertControllerTest.TestSecurity.class)
class NearbyAlertControllerTest {
    @Autowired MockMvc mvc;
    @MockitoBean NearbyAlertService service;
    @MockitoBean JwtDecoder decoder;
    @TestConfiguration static class TestSecurity {
        @Bean SecurityFilterChain security(HttpSecurity http) throws Exception {
            return http.csrf(csrf -> csrf.disable()).authorizeHttpRequests(a -> a.anyRequest().authenticated())
                    .oauth2ResourceServer(o -> o.jwt(jwt -> {})).build();
        }
    }
    @Test void authenticatedResponseIsNotCached() throws Exception {
        when(service.find(any(),any())).thenReturn(new AlertApplicationService.Page(List.of(),null));
        mvc.perform(post("/v1/alerts/nearby").with(jwt()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"center\":{\"latitude\":10,\"longitude\":-74}}"))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control","private, no-store"));
    }
    @Test void anonymousAndInvalidLocationAreRejected() throws Exception {
        mvc.perform(post("/v1/alerts/nearby").contentType(MediaType.APPLICATION_JSON)
                .content("{\"center\":{\"latitude\":10,\"longitude\":-74}}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/v1/alerts/nearby").with(jwt()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"center\":{\"latitude\":10}}"))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(service);
    }
}
