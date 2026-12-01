package com.jhandev.transpormap.identity.persistence;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import java.util.UUID;
import org.hibernate.annotations.DynamicUpdate;

@Entity
@Table(name = "tm_account", schema = "transpormap_private")
@DynamicUpdate
class AccountEntity {
    @Id
    private UUID id;
    private String issuer;
    private String subject;
    private String alias;
    private String state;
    private String role;
    @Version
    private Long version;

    protected AccountEntity() {}

    AccountEntity(UUID id, String issuer, String subject, String alias) {
        this.id = id;
        this.issuer = issuer;
        this.subject = subject;
        this.alias = alias;
        this.state = "ACTIVE";
        this.role = "USER";
    }

    void changeAlias(String alias) {
        this.alias = alias;
    }

    AccountRepository.ModerationAccount moderationView() {
        return new AccountRepository.ModerationAccount(role, state);
    }

    void setSuspended(boolean suspended) {
        state = suspended ? "SUSPENDED" : "ACTIVE";
    }

    AccountRepository.Account view() {
        return new AccountRepository.Account(id, alias, role);
    }
}
