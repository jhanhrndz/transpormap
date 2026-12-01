package com.jhandev.transpormap.alert.persistence;

import org.springframework.data.jpa.repository.JpaRepository;

interface ConfirmationRows extends JpaRepository<AlertConfirmationEntity, AlertConfirmationEntity.Key> {}
