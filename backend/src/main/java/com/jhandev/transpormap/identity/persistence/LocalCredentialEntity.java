package com.jhandev.transpormap.identity.persistence;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.UUID;

@Entity
@Table(name = "tm_local_credential", schema = "transpormap_private")
class LocalCredentialEntity {
    @Id
    @Column(name = "account_id")
    private UUID accountId;
    private String email;
    @Column(name = "password_hash")
    private String passwordHash;

    protected LocalCredentialEntity() {}

    LocalCredentialEntity(UUID accountId, String email, String passwordHash) {
        this.accountId = accountId;
        this.email = email;
        this.passwordHash = passwordHash;
    }
}
