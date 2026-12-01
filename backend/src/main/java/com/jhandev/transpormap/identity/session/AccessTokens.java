package com.jhandev.transpormap.identity.session;

import com.nimbusds.jose.jwk.RSAKey;
import java.time.Clock;
import java.util.List;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "transpormap.auth.local.enabled", havingValue = "true")
class AccessTokens {
    static final long LIFETIME_SECONDS = 300;
    private final JwtEncoder encoder;
    private final String kid;

    AccessTokens(JwtEncoder encoder, RSAKey signingKey) {
        this.encoder = encoder;
        this.kid = signingKey.getKeyID();
    }

    String issue(UUID accountId, String role) {
        var now = Clock.systemUTC().instant();
        var header = JwsHeader.with(SignatureAlgorithm.RS256).keyId(kid).build();
        var claims = JwtClaimsSet.builder().issuer(SessionJwtConfiguration.ISSUER)
                .audience(List.of(SessionJwtConfiguration.AUDIENCE)).subject(accountId.toString())
                .issuedAt(now).expiresAt(now.plusSeconds(LIFETIME_SECONDS)).id(UUID.randomUUID().toString())
                .claim("role", role).build();
        return encoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
    }
}
