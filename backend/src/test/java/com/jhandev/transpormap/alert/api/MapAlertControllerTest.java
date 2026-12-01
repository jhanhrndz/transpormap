package com.jhandev.transpormap.alert.api;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(controllers=MapAlertController.class,properties="transpormap.api.enabled=true")
@Import(MapAlertControllerTest.TestSecurity.class)
class MapAlertControllerTest {
    @Autowired MockMvc mvc;
    @MockitoBean MapAlertService service;
    @MockitoBean JwtDecoder decoder;
    @TestConfiguration static class TestSecurity {
        @Bean SecurityFilterChain security(HttpSecurity http) throws Exception {
            return http.csrf(csrf -> csrf.disable()).authorizeHttpRequests(a -> a.anyRequest().authenticated())
                    .oauth2ResourceServer(o -> o.jwt(jwt -> {})).build();
        }
    }
    @Test void validBoundsReturnTotalAndNoStore() throws Exception {
        when(service.map(any(),any())).thenReturn(new MapAlertService.MapResponse(List.of(),36,false));
        mvc.perform(post("/v1/alerts/map").with(jwt()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"bounds\":{\"south\":-5,\"west\":-80,\"north\":13,\"east\":-66}}"))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control","private, no-store"))
                .andExpect(jsonPath("$.total").value(36)).andExpect(jsonPath("$.truncated").value(false));
    }
    @Test void missingBoundsAndAnonymousAreRejected() throws Exception {
        mvc.perform(post("/v1/alerts/map").with(jwt()).contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/v1/alerts/map").contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isUnauthorized());
        verifyNoInteractions(service);
    }

    @Test void forwardsTheNearbyRadiusAndRejectsAnOutOfRangeValue() throws Exception {
        when(service.map(any(),any())).thenReturn(new MapAlertService.MapResponse(List.of(),0,false));
        String query = """
                {"bounds":{"south":-5,"west":-80,"north":13,"east":-66},
                 "center":{"latitude":4.7,"longitude":-74.1},"radiusMeters":%d}
                """;
        mvc.perform(post("/v1/alerts/map").with(jwt()).contentType(MediaType.APPLICATION_JSON)
                .content(query.formatted(5000))).andExpect(status().isOk());
        verify(service).map(any(),argThat(search -> search.radiusMeters() == 5000));
        mvc.perform(post("/v1/alerts/map").with(jwt()).contentType(MediaType.APPLICATION_JSON)
                .content(query.formatted(100001))).andExpect(status().isBadRequest());
        verifyNoMoreInteractions(service);
    }
}
