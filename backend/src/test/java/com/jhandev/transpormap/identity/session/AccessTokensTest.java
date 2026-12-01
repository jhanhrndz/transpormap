package com.jhandev.transpormap.identity.session;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import java.time.Duration;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.JwtException;

class AccessTokensTest {
    @Test
    void signsAccessTokenAndAllowsPreviousPublicKeyDuringRotation() throws Exception {
        var config = new SessionJwtConfiguration();
        var previous = new RSAKeyGenerator(2048).keyID("previous").generate();
        var current = new RSAKeyGenerator(2048).keyID("current").generate();
        var account = UUID.randomUUID();
        var token = new AccessTokens(config.sessionJwtEncoder(previous), previous).issue(account, "ADMIN");
        var overlap = new JWKSet(previous.toPublicJWK()).toString();
        var decoded = config.sessionJwtDecoder(current, overlap).decode(token);

        assertThat(decoded.getHeaders()).containsEntry("kid", "previous").containsEntry("alg", "RS256");
        assertThat(decoded.getSubject()).isEqualTo(account.toString());
        assertThat(decoded.getClaimAsString("role")).isEqualTo("ADMIN");
        assertThat(Duration.between(decoded.getIssuedAt(), decoded.getExpiresAt())).isEqualTo(Duration.ofMinutes(5));
        assertThatThrownBy(() -> config.sessionJwtDecoder(current, "").decode(token)).isInstanceOf(JwtException.class);
    }

    @Test
    void rejectsSigningConfigurationWithWrongKidOrPublicOnlyKey() throws Exception {
        var config = new SessionJwtConfiguration();
        var key = new RSAKeyGenerator(2048).keyID("active").generate();
        assertThatThrownBy(() -> config.signingKey(key.toJSONString(), "wrong"))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> config.signingKey(key.toPublicJWK().toJSONString(), "active"))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
