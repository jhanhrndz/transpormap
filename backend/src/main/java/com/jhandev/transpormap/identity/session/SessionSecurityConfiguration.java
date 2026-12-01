package com.jhandev.transpormap.identity.session;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;

@Configuration
@EnableMethodSecurity
@ConditionalOnProperty(name = "transpormap.auth.local.enabled", havingValue = "true")
class SessionSecurityConfiguration {
    @Bean
    @Order(0)
    SecurityFilterChain sessionSecurity(HttpSecurity http,
            @Value("${transpormap.auth.cookie.secure:true}") boolean secure) throws Exception {
        var repository = new CookieCsrfTokenRepository();
        repository.setCookieCustomizer(cookie -> cookie.secure(secure).sameSite("Strict").path("/v1/auth"));
        return http.securityMatcher("/v1/auth/**")
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .requestCache(AbstractHttpConfigurer::disable)
                .logout(AbstractHttpConfigurer::disable)
                .csrf(csrf -> csrf.csrfTokenRepository(repository))
                .authorizeHttpRequests(auth -> auth.anyRequest().permitAll())
                .build();
    }
}
