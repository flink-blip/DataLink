package com.datalink.redis;

import com.datalink.crypto.AesGcmCrypto;
import com.datalink.datasource.Datasource;
import io.lettuce.core.AbstractRedisClient;
import io.lettuce.core.RedisClient;
import io.lettuce.core.RedisURI;
import io.lettuce.core.api.StatefulConnection;
import io.lettuce.core.api.StatefulRedisConnection;
import io.lettuce.core.cluster.ClusterClientOptions;
import io.lettuce.core.cluster.ClusterTopologyRefreshOptions;
import io.lettuce.core.cluster.RedisClusterClient;
import io.lettuce.core.cluster.api.StatefulRedisClusterConnection;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 统一管理 Redis 连接：standalone 用 RedisClient，cluster 用 RedisClusterClient。
 * 两种连接的同步命令对象都实现了 RedisStringCommands / RedisHashCommands 等细粒度接口，
 * 业务层可通过 RedisHandle 拿到对应的 Object 然后 cast 使用。
 */
@Component
public class RedisConnectionManager {
    private static final Logger log = LoggerFactory.getLogger(RedisConnectionManager.class);

    private final AesGcmCrypto crypto;
    private final Map<Long, Holder> cache = new ConcurrentHashMap<>();

    public RedisConnectionManager(AesGcmCrypto crypto) {
        this.crypto = crypto;
    }

    public RedisHandle getOrCreate(Datasource ds) {
        Holder h = cache.computeIfAbsent(ds.getId(), id -> build(ds));
        return new RedisHandle(h.sync, h.cluster);
    }

    public void evict(Long datasourceId) {
        Holder h = cache.remove(datasourceId);
        if (h != null) {
            try { h.connection.close(); } catch (Exception ignore) {}
            try { h.client.shutdown(Duration.ZERO, Duration.ofSeconds(2)); } catch (Exception ignore) {}
        }
    }

    public TestResult test(String host, int port, String username, String password,
                           String defaultDb, boolean ssl, boolean cluster) {
        long start = System.currentTimeMillis();
        AbstractRedisClient client = null;
        StatefulConnection<String, String> conn = null;
        try {
            int db = parseDb(defaultDb);
            RedisURI uri = buildUri(host, port, username, password, db, ssl);
            String pong;
            if (cluster) {
                RedisClusterClient cc = RedisClusterClient.create(uri);
                cc.setOptions(clusterOptions());
                cc.setDefaultTimeout(Duration.ofSeconds(5));   // 测试不通时不要卡 60s
                client = cc;
                StatefulRedisClusterConnection<String, String> cConn = cc.connect();
                conn = cConn;
                pong = cConn.sync().ping();
            } else {
                RedisClient rc = RedisClient.create(uri);
                rc.setDefaultTimeout(Duration.ofSeconds(5));
                client = rc;
                StatefulRedisConnection<String, String> sConn = rc.connect();
                conn = sConn;
                pong = sConn.sync().ping();
            }
            long elapsed = System.currentTimeMillis() - start;
            return new TestResult("PONG".equalsIgnoreCase(pong), elapsed,
                    pong + (cluster ? " (cluster)" : ""));
        } catch (Exception e) {
            log.warn("Redis connection test failed (cluster={}): {}", cluster, e.getMessage());
            return new TestResult(false, System.currentTimeMillis() - start, e.getMessage());
        } finally {
            if (conn != null) try { conn.close(); } catch (Exception ignore) {}
            if (client != null) try { client.shutdown(Duration.ZERO, Duration.ofSeconds(2)); } catch (Exception ignore) {}
        }
    }

    private Holder build(Datasource ds) {
        String password = crypto.decrypt(ds.getPasswordEncrypted());
        boolean ssl = ds.getSslEnabled() != null && ds.getSslEnabled() == 1;
        boolean cluster = ds.getClusterMode() != null && ds.getClusterMode() == 1;
        int db = parseDb(ds.getDefaultDb());
        RedisURI uri = buildUri(ds.getHost(), ds.getPort(), ds.getUsername(), password, db, ssl);

        if (cluster) {
            RedisClusterClient cc = RedisClusterClient.create(uri);
            cc.setOptions(clusterOptions());
            StatefulRedisClusterConnection<String, String> conn = cc.connect();
            log.info("Redis CLUSTER connection established: ds={} {}:{} (configEndpoint)",
                    ds.getId(), ds.getHost(), ds.getPort());
            return new Holder(cc, conn, conn.sync(), true);
        } else {
            RedisClient rc = RedisClient.create(uri);
            rc.setDefaultTimeout(Duration.ofSeconds(10));
            StatefulRedisConnection<String, String> conn = rc.connect();
            log.info("Redis STANDALONE connection established: ds={} {}:{}/db{}",
                    ds.getId(), ds.getHost(), ds.getPort(), db);
            return new Holder(rc, conn, conn.sync(), false);
        }
    }

    private RedisURI buildUri(String host, int port, String username, String password,
                              int defaultDb, boolean ssl) {
        RedisURI.Builder b = RedisURI.builder()
                .withHost(host)
                .withPort(port)
                .withDatabase(defaultDb)
                .withTimeout(Duration.ofSeconds(5));
        if (ssl) b.withSsl(true).withVerifyPeer(false);
        if (password != null && !password.isEmpty()) {
            if (username != null && !username.isBlank() && !"default".equalsIgnoreCase(username)) {
                b.withAuthentication(username, password.toCharArray());
            } else {
                b.withPassword(password.toCharArray());
            }
        }
        return b.build();
    }

    private ClusterClientOptions clusterOptions() {
        // 周期性自动刷新拓扑（应对节点切换）；触发刷新还在 MOVED / ASK 重定向时
        return ClusterClientOptions.builder()
                .topologyRefreshOptions(ClusterTopologyRefreshOptions.builder()
                        .enablePeriodicRefresh(Duration.ofSeconds(30))
                        .enableAllAdaptiveRefreshTriggers()
                        .build())
                .build();
    }

    private int parseDb(String s) {
        if (s == null || s.isBlank()) return 0;
        try { return Math.max(0, Math.min(15, Integer.parseInt(s.trim()))); }
        catch (NumberFormatException e) { return 0; }
    }

    @PreDestroy
    public void shutdown() {
        cache.values().forEach(h -> {
            try { h.connection.close(); } catch (Exception ignore) {}
            try { h.client.shutdown(Duration.ZERO, Duration.ofSeconds(2)); } catch (Exception ignore) {}
        });
        cache.clear();
    }

    public record TestResult(boolean success, long latencyMs, String message) {}

    private static class Holder {
        final AbstractRedisClient client;
        final StatefulConnection<String, String> connection;
        final Object sync;
        final boolean cluster;
        Holder(AbstractRedisClient client, StatefulConnection<String, String> connection,
               Object sync, boolean cluster) {
            this.client = client;
            this.connection = connection;
            this.sync = sync;
            this.cluster = cluster;
        }
    }
}
