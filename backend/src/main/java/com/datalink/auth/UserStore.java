package com.datalink.auth;

import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;

/**
 * User registry backed by t_user (MySQL). Boot-time seeding inserts admin/dba/dev only when missing,
 * so user changes (password / new accounts) survive restarts.
 */
@Component
public class UserStore {
    private static final Logger log = LoggerFactory.getLogger(UserStore.class);

    private final UserRepository repo;
    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder();

    public UserStore(UserRepository repo) {
        this.repo = repo;
    }

    @PostConstruct
    @Transactional
    public void seed() {
        seedIfMissing("admin", "datalink123", "ADMIN");
        seedIfMissing("dba",   "datalink123", "DBA");
        seedIfMissing("dev",   "datalink123", "DEV");
    }

    private void seedIfMissing(String username, String rawPassword, String role) {
        if (repo.existsByUsername(username)) return;
        User u = new User();
        u.setUsername(username);
        u.setPasswordHash(encoder.encode(rawPassword));
        u.setRole(role);
        u.setStatus("ACTIVE");
        u.setCreatedAt(LocalDateTime.now());
        u.setUpdatedAt(LocalDateTime.now());
        repo.save(u);
        log.info("seeded built-in user: {} (role={})", username, role);
    }

    public User findByUsername(String username) {
        return repo.findByUsername(username).orElse(null);
    }

    public boolean verify(String rawPassword, String hashed) {
        return encoder.matches(rawPassword, hashed);
    }

    @Transactional
    public void recordLogin(String username) {
        repo.findByUsername(username).ifPresent(u -> {
            u.setLastLoginAt(LocalDateTime.now());
            repo.save(u);
        });
    }
}
