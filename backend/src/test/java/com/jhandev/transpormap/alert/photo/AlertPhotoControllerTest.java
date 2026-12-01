package com.jhandev.transpormap.alert.photo;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.util.UUID;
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

@WebMvcTest(controllers=AlertPhotoController.class,properties="transpormap.api.enabled=true")
@Import(AlertPhotoControllerTest.TestSecurity.class)
class AlertPhotoControllerTest {
    private static final UUID ALERT=UUID.fromString("b83bdbd4-a155-472a-8d43-e0e8add98d74");
    @Autowired MockMvc mvc;
    @MockitoBean AlertPhotoService service;
    @MockitoBean JwtDecoder decoder;

    @TestConfiguration
    static class TestSecurity {
        @Bean SecurityFilterChain testSecurity(HttpSecurity http) throws Exception {
            return http.csrf(csrf -> csrf.disable()).authorizeHttpRequests(auth -> auth.anyRequest().authenticated())
                    .oauth2ResourceServer(oauth -> oauth.jwt(jwt -> {})).build();
        }
    }

    @Test void uploadAcceptsRawJpegAndReturnsNoContent() throws Exception {
        byte[] jpeg={(byte)0xff,(byte)0xd8,(byte)0xff,1};
        mvc.perform(post("/v1/alerts/"+ALERT+"/photo").with(jwt()).contentType("image/jpeg").content(jpeg))
                .andExpect(status().isNoContent());
        verify(service).upload(any(),eq(ALERT),argThat(actual -> java.util.Arrays.equals(actual,jpeg)));
    }

    @Test void uploadRejectsBodiesLargerThanFiveMebibytesBeforeCallingService() throws Exception {
        byte[] oversized = new byte[5 * 1024 * 1024 + 1];
        mvc.perform(post("/v1/alerts/"+ALERT+"/photo").with(jwt()).contentType("image/jpeg").content(oversized))
                .andExpect(status().isPayloadTooLarge());
        verifyNoInteractions(service);
    }

    @Test void photoReadIsAuthenticatedAndNeverCached() throws Exception {
        byte[] jpeg={(byte)0xff,(byte)0xd8,(byte)0xff};
        when(service.read(any(),eq(ALERT))).thenReturn(new AlertPhotoService.Photo(jpeg,"a".repeat(64)));
        mvc.perform(get("/v1/alerts/"+ALERT+"/photo").with(jwt()))
                .andExpect(status().isOk()).andExpect(content().contentType(MediaType.IMAGE_JPEG))
                .andExpect(header().string("Cache-Control","no-store"))
                .andExpect(header().string("X-Content-Type-Options","nosniff"))
                .andExpect(content().bytes(jpeg));
    }

    @Test void anonymousCannotUploadOrReadPhoto() throws Exception {
        mvc.perform(post("/v1/alerts/"+ALERT+"/photo").contentType("image/jpeg").content(new byte[]{1}))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/v1/alerts/"+ALERT+"/photo")).andExpect(status().isUnauthorized());
        verifyNoInteractions(service);
    }

    @Test void suspendedAccountCannotReadPhotoAndGetsForbidden() throws Exception {
        when(service.read(any(),eq(ALERT))).thenThrow(new AlertPhotoService.Forbidden());
        mvc.perform(get("/v1/alerts/"+ALERT+"/photo").with(jwt()))
                .andExpect(status().isForbidden());
    }
}
