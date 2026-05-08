package com.datalink.datasource;

import com.datalink.crypto.AesGcmCrypto;
import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Caches one HikariDataSource per platform-managed datasource.
 * Pool is created lazily on first access and reused across requests.
 */
@Component
public class ConnectionPoolManager {
    private static final Logger log = LoggerFactory.getLogger(ConnectionPoolManager.class);

    private final Map<Long, HikariDataSource> pools = new ConcurrentHashMap<>();
    private final AesGcmCrypto crypto;
    private final String mysqlTimezone;

    public ConnectionPoolManager(AesGcmCrypto crypto,
                                 @Value("${datalink.jdbc.mysql-server-timezone:Asia/Shanghai}") String mysqlTimezone) {
        this.crypto = crypto;
        this.mysqlTimezone = mysqlTimezone;
    }

    public DataSource getOrCreate(Datasource ds) {
        return pools.computeIfAbsent(ds.getId(), id -> build(ds));
    }

    /** Test connectivity without registering the pool. */
    public DatasourceDTO.TestResult test(String dbType, String host, int port, String username,
                                         String password, String defaultDb, boolean sslEnabled) {
        long start = System.currentTimeMillis();
        HikariConfig cfg = baseConfig(dbType, host, port, username, password, defaultDb, sslEnabled);
        cfg.setMaximumPoolSize(1);
        cfg.setConnectionTimeout(5000);
        cfg.setPoolName("DataLink-Test-" + System.nanoTime());
        try (HikariDataSource hds = new HikariDataSource(cfg);
             Connection c = hds.getConnection()) {
            boolean valid = c.isValid(3);
            long elapsed = System.currentTimeMillis() - start;
            return new DatasourceDTO.TestResult(valid, elapsed, valid ? "ok" : "connection invalid");
        } catch (SQLException | RuntimeException e) {
            log.warn("connection test failed: {}", e.getMessage());
            return new DatasourceDTO.TestResult(false, System.currentTimeMillis() - start, e.getMessage());
        }
    }

    public void evict(Long datasourceId) {
        HikariDataSource hds = pools.remove(datasourceId);
        if (hds != null) hds.close();
    }

    private HikariDataSource build(Datasource ds) {
        String password = crypto.decrypt(ds.getPasswordEncrypted());
        boolean ssl = ds.getSslEnabled() != null && ds.getSslEnabled() == 1;
        HikariConfig cfg = baseConfig(ds.getDbType(), ds.getHost(), ds.getPort(),
                ds.getUsername(), password, ds.getDefaultDb(), ssl);
        cfg.setMaximumPoolSize(10);
        cfg.setMinimumIdle(1);
        cfg.setConnectionTimeout(5000);
        cfg.setIdleTimeout(60_000);
        cfg.setMaxLifetime(600_000);
        cfg.setPoolName("DataLink-DS-" + ds.getId());
        return new HikariDataSource(cfg);
    }

    private HikariConfig baseConfig(String dbType, String host, int port, String username,
                                    String password, String defaultDb, boolean sslEnabled) {
        HikariConfig cfg = new HikariConfig();
        if ("MYSQL".equalsIgnoreCase(dbType)) {
            String db = defaultDb == null || defaultDb.isBlank() ? "" : "/" + defaultDb;
            String sslParams = sslEnabled
                    ? "useSSL=true&requireSSL=true&verifyServerCertificate=false"
                    : "useSSL=false";
            cfg.setJdbcUrl("jdbc:mysql://" + host + ":" + port + db
                    + "?" + sslParams
                    + "&serverTimezone=" + mysqlTimezone
                    + "&characterEncoding=UTF-8"
                    + "&allowPublicKeyRetrieval=true"
                    + "&connectionCollation=utf8mb4_unicode_ci"
                    + "&connectTimeout=5000"
                    + "&socketTimeout=60000");
            cfg.setDriverClassName("com.mysql.cj.jdbc.Driver");
        } else if ("POSTGRESQL".equalsIgnoreCase(dbType) || "POSTGRES".equalsIgnoreCase(dbType)) {
            // PG 必须指定数据库名；默认走 postgres
            String db = defaultDb == null || defaultDb.isBlank() ? "postgres" : defaultDb;
            String sslParams = sslEnabled
                    ? "&ssl=true&sslmode=require"
                    : "&sslmode=disable";
            cfg.setJdbcUrl("jdbc:postgresql://" + host + ":" + port + "/" + db
                    + "?ApplicationName=DataLink"
                    + "&connectTimeout=5"
                    + "&socketTimeout=60"
                    + sslParams);
            cfg.setDriverClassName("org.postgresql.Driver");
        } else {
            throw new IllegalArgumentException("Unsupported db type: " + dbType + " (currently MYSQL, POSTGRESQL)");
        }
        cfg.setUsername(username);
        cfg.setPassword(password);
        return cfg;
    }

    @PreDestroy
    public void shutdown() {
        pools.values().forEach(HikariDataSource::close);
        pools.clear();
    }
}
