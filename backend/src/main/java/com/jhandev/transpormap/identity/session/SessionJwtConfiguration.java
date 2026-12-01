package com.jhandev.transpormap.identity.session;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.source.ImmutableJWKSet;
import com.nimbusds.jose.proc.JWSVerificationKeySelector;
import com.nimbusds.jose.proc.SecurityContext;
import com.nimbusds.jwt.proc.DefaultJWTProcessor;
import java.text.ParseException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jwt.JwtAudienceValidator;
import org.springframework.security.oauth2.jwt.JwtClaimValidator;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtIssuerValidator;
import org.springframework.security.oauth2.jwt.JwtTimestampValidator;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;

@Configuration
@ConditionalOnProperty(name = "transpormap.auth.local.enabled", havingValue = "true")
class SessionJwtConfiguration {
    static final String ISSUER = "urn:transpormap:local";
    static final String AUDIENCE = "transpormap-api";

    @Bean
    RSAKey signingKey(@Value("${transpormap.auth.signing-jwk}") String json,
                      @Value("${transpormap.auth.active-kid}") String kid) {
        try {
            RSAKey key = RSAKey.parse(json);
            if (kid.isBlank() || !kid.equals(key.getKeyID()) || !key.isPrivate() || key.size() < 2048) {
                throw new IllegalArgumentException("Clave RSA de firma inválida");
            }
            return key;
        } catch (ParseException exception) {
            throw new IllegalArgumentException("JWK de firma inválida");
        }
    }

    @Bean
    JwtEncoder sessionJwtEncoder(RSAKey signingKey) {
        return new NimbusJwtEncoder(new ImmutableJWKSet<>(new JWKSet(signingKey)));
    }

    @Bean
    JwtDecoder sessionJwtDecoder(RSAKey signingKey,
            @Value("${transpormap.auth.verification-jwks:}") String previousKeys) throws ParseException {
        var keys = new ArrayList<>(List.of(signingKey.toPublicJWK()));
        var ids = new HashSet<>(List.of(signingKey.getKeyID()));
        if (!previousKeys.isBlank()) {
            for (var key : JWKSet.parse(previousKeys).getKeys()) {
                if (!(key instanceof RSAKey rsa) || rsa.isPrivate() || rsa.size() < 2048
                        || rsa.getKeyID() == null || rsa.getKeyID().isBlank() || !ids.add(rsa.getKeyID())) {
                    throw new IllegalArgumentException("Clave RSA anterior de verificación inválida");
                }
                keys.add(rsa);
            }
        }
        var processor = new DefaultJWTProcessor<SecurityContext>();
        processor.setJWSKeySelector(new JWSVerificationKeySelector<>(JWSAlgorithm.RS256,
                new ImmutableJWKSet<>(new JWKSet(List.copyOf(keys)))));
        var decoder = new NimbusJwtDecoder(processor);
        decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(
                new JwtIssuerValidator(ISSUER), new JwtAudienceValidator(AUDIENCE),
                new JwtTimestampValidator(Duration.ZERO),
                new JwtClaimValidator<>("sub", value -> value instanceof String subject && !subject.isBlank()),
                new JwtClaimValidator<>("exp", value -> value != null),
                new JwtClaimValidator<>("role", value -> "USER".equals(value) || "ADMIN".equals(value)),
                jwt -> jwt.getHeaders().get("kid") instanceof String kid && ids.contains(kid)
                        ? OAuth2TokenValidatorResult.success()
                        : OAuth2TokenValidatorResult.failure(new OAuth2Error("invalid_token"))));
        return decoder;
    }
}
