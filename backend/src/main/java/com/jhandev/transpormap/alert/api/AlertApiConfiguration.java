package com.jhandev.transpormap.alert.api;

import com.jhandev.transpormap.alert.persistence.AlertRepository;
import com.jhandev.transpormap.identity.persistence.AccountRepository;
import com.jhandev.transpormap.identity.AccountProfileService;
import com.jhandev.transpormap.alert.photo.AlertPhotoService;
import com.jhandev.transpormap.alert.photo.LocalPhotoStorage;
import com.jhandev.transpormap.moderation.ModerationRepository;
import com.jhandev.transpormap.moderation.ModerationService;
import com.jhandev.transpormap.moderation.persistence.JdbcModerationRepository;
import java.net.URI;
import java.time.Clock;
import java.util.Arrays;
import java.util.List;
import java.nio.file.Path;
import javax.sql.DataSource;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.oauth2.server.resource.authentication.JwtGrantedAuthoritiesConverter;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

@Configuration
@ConditionalOnProperty(name="transpormap.api.enabled", havingValue="true")
@EnableScheduling
class AlertApiConfiguration {
    @Bean AlertApplicationService alertApplicationService(AlertRepository alerts, AccountRepository accounts) {
        return new AlertApplicationService(accounts, alerts, Clock.systemUTC());
    }
    @Bean AlertPhotoService alertPhotoService(AlertRepository alerts, AccountRepository accounts,
            @Value("${transpormap.photos.directory:var/photos}") String directory) {
        return new AlertPhotoService(accounts, alerts,
                new LocalPhotoStorage(Path.of(directory)));
    }
    @Bean AccountProfileService accountProfileService(AccountRepository accounts) {
        return new AccountProfileService(accounts);
    }
    @Bean ModerationRepository moderationRepository(DataSource source) {
        return new JdbcModerationRepository(source);
    }
    @Bean ModerationService moderationService(AccountRepository accounts, ModerationRepository moderationRepository) {
        return new ModerationService(accounts, moderationRepository, Clock.systemUTC());
    }
    @Bean com.jhandev.transpormap.moderation.ModerationRetentionService moderationRetentionService(
            ModerationService moderationService,
            @Value("${transpormap.moderation.audit-retention-days:180}") int retentionDays) {
        return new com.jhandev.transpormap.moderation.ModerationRetentionService(
                moderationService, Clock.systemUTC(), java.time.Duration.ofDays(retentionDays));
    }
    @Bean CorsConfigurationSource corsConfigurationSource(@Value("${transpormap.api.allowed-origins:http://localhost:5173}") String origins) {
        var allowed=Arrays.stream(origins.split(",",-1)).map(String::trim).toList();
        if (allowed.isEmpty()) throw new IllegalArgumentException("Orígenes CORS inválidos");
        for (String value : allowed) {
            URI uri;
            try { uri=URI.create(value); } catch (IllegalArgumentException e) { throw new IllegalArgumentException("Origen CORS inválido"); }
            String host=uri.getHost();
            boolean local=host!=null && (host.equalsIgnoreCase("localhost") || host.equals("127.0.0.1") || host.equals("[::1]"));
            boolean allowedScheme="https".equalsIgnoreCase(uri.getScheme()) || (local && "http".equalsIgnoreCase(uri.getScheme()));
            if (!allowedScheme || host==null || uri.getRawUserInfo()!=null || uri.getRawQuery()!=null
                    || uri.getRawFragment()!=null || (uri.getRawPath()!=null && !uri.getRawPath().isEmpty())
                    || uri.getPort()>65535) throw new IllegalArgumentException("Origen CORS inválido");
        }
        var config=new CorsConfiguration();
        config.setAllowedOrigins(allowed);
        config.setAllowedMethods(List.of("GET","POST","PUT","PATCH","DELETE"));
        config.setAllowedHeaders(List.of("Authorization","Content-Type","Idempotency-Key"));
        config.setAllowCredentials(false);
        var source=new UrlBasedCorsConfigurationSource(); source.registerCorsConfiguration("/v1/alerts/**",config);
        source.registerCorsConfiguration("/v1/me/**",config);
        source.registerCorsConfiguration("/v1/moderation/**",config);
        source.registerCorsConfiguration("/v1/admin/**",config);
        return source;
    }
    @Bean @Order(1) SecurityFilterChain alertSecurity(HttpSecurity http, JwtDecoder decoder,
            @Qualifier("corsConfigurationSource") CorsConfigurationSource cors) throws Exception {
        var authorities = new JwtGrantedAuthoritiesConverter();
        authorities.setAuthoritiesClaimName("role");
        authorities.setAuthorityPrefix("ROLE_");
        var authentication = new JwtAuthenticationConverter();
        authentication.setJwtGrantedAuthoritiesConverter(authorities);
        return http.securityMatcher("/v1/alerts", "/v1/alerts/**", "/v1/me", "/v1/me/**",
                        "/v1/moderation/**", "/v1/admin/**")
                .cors(settings -> settings.configurationSource(cors))
                .csrf(csrf -> csrf.disable())
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(authorize -> authorize.anyRequest().authenticated())
                .oauth2ResourceServer(oauth -> oauth.jwt(jwt -> jwt.decoder(decoder)
                        .jwtAuthenticationConverter(authentication)))
                .build();
    }
}
