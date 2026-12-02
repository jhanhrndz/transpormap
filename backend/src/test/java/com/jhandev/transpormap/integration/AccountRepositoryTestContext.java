package com.jhandev.transpormap.integration;

import com.jhandev.transpormap.identity.persistence.AccountRepository;
import com.jhandev.transpormap.alert.persistence.AlertRepository;
import com.jhandev.transpormap.alert.persistence.PostgisDialect;
import com.jhandev.transpormap.moderation.ModerationRepository;
import jakarta.persistence.EntityManagerFactory;
import java.time.Clock;
import java.util.Map;
import javax.sql.DataSource;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.ComponentScan;
import org.springframework.core.env.MapPropertySource;
import org.springframework.dao.annotation.PersistenceExceptionTranslationPostProcessor;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.orm.jpa.LocalContainerEntityManagerFactoryBean;
import org.springframework.orm.jpa.vendor.HibernateJpaVendorAdapter;
import org.springframework.transaction.annotation.EnableTransactionManagement;

public final class AccountRepositoryTestContext {
    private AccountRepositoryTestContext() {}

    static AnnotationConfigApplicationContext open(DataSource source) {
        return open(source, 5);
    }

    public static AnnotationConfigApplicationContext open(DataSource source, int quota) {
        return open(source, quota, Clock.systemUTC());
    }

    static AnnotationConfigApplicationContext open(DataSource source, int quota, Clock clock) {
        var context = new AnnotationConfigApplicationContext();
        context.getEnvironment().getPropertySources().addFirst(
                new MapPropertySource("account-test", Map.of("transpormap.auth.local.enabled", "true",
                        "transpormap.api.enabled", "true", "transpormap.alerts.max-per-account-per-hour", quota)));
        context.registerBean(DataSource.class, () -> source);
        context.registerBean(Clock.class, () -> clock);
        context.register(JpaConfig.class);
        context.refresh();
        return context;
    }

    @TestConfiguration(proxyBeanMethods = false)
    @EnableTransactionManagement
    @EnableJpaRepositories(basePackageClasses = {AccountRepository.class, AlertRepository.class, ModerationRepository.class})
    @ComponentScan(basePackageClasses = {AccountRepository.class, AlertRepository.class},
            basePackages = "com.jhandev.transpormap.moderation.persistence")
    static class JpaConfig {
        @Bean
        static PersistenceExceptionTranslationPostProcessor translatePersistenceExceptions() {
            return new PersistenceExceptionTranslationPostProcessor();
        }

        @Bean
        LocalContainerEntityManagerFactoryBean entityManagerFactory(DataSource source) {
            var factory = new LocalContainerEntityManagerFactoryBean();
            factory.setDataSource(source);
            factory.setPackagesToScan(AccountRepository.class.getPackageName(), AlertRepository.class.getPackageName(),
                    ModerationRepository.class.getPackageName());
            factory.setJpaVendorAdapter(new HibernateJpaVendorAdapter());
            factory.setJpaPropertyMap(Map.of("hibernate.hbm2ddl.auto", "validate",
                    "hibernate.dialect", PostgisDialect.class.getName()));
            return factory;
        }

        @Bean
        JpaTransactionManager transactionManager(EntityManagerFactory factory) {
            return new JpaTransactionManager(factory);
        }
    }
}
