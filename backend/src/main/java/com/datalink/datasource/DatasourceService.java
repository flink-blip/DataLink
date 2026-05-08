package com.datalink.datasource;

import com.datalink.audit.AuditLogService;
import com.datalink.common.AuthContext;
import com.datalink.common.BusinessException;
import com.datalink.crypto.AesGcmCrypto;
import com.datalink.redis.RedisConnectionManager;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;

@Service
public class DatasourceService {
    private final DatasourceRepository repository;
    private final AesGcmCrypto crypto;
    private final ConnectionPoolManager poolManager;
    private final AuditLogService auditLogService;

    @Autowired(required = false)
    @Lazy
    private RedisConnectionManager redisManager;

    public DatasourceService(DatasourceRepository repository, AesGcmCrypto crypto,
                             ConnectionPoolManager poolManager, AuditLogService auditLogService) {
        this.repository = repository;
        this.crypto = crypto;
        this.poolManager = poolManager;
        this.auditLogService = auditLogService;
    }

    public List<DatasourceDTO.View> list() {
        return repository.findByDeletedOrderByIdDesc(0).stream()
                .map(DatasourceDTO.View::from)
                .toList();
    }

    public Datasource getOrThrow(Long id) {
        return repository.findByIdAndDeleted(id, 0)
                .orElseThrow(() -> new BusinessException(404, "数据源不存在"));
    }

    public DatasourceDTO.View getView(Long id) {
        return DatasourceDTO.View.from(getOrThrow(id));
    }

    @Transactional
    public DatasourceDTO.View create(DatasourceDTO.CreateRequest req) {
        AuthContext.CurrentUser cu = AuthContext.get();
        boolean isRedis = "REDIS".equalsIgnoreCase(req.dbType);
        // 关系型数据库必须有用户名 / 密码；Redis 两者都可空
        if (!isRedis) {
            if (req.username == null || req.username.isBlank()) {
                throw new BusinessException("MySQL / PostgreSQL 数据源必须填用户名");
            }
            if (req.password == null || req.password.isBlank()) {
                throw new BusinessException("MySQL / PostgreSQL 数据源必须填密码");
            }
        }
        Datasource d = new Datasource();
        d.setName(req.name);
        d.setDbType(req.dbType.toUpperCase());
        d.setHost(req.host);
        d.setPort(req.port);
        d.setUsername(req.username == null ? "" : req.username);
        // 加密空字符串以确保解密路径一致；ConnectionPoolManager 看到空密码也能跳过 AUTH
        d.setPasswordEncrypted(crypto.encrypt(req.password == null ? "" : req.password));
        d.setDefaultDb(req.defaultDb);
        d.setPermissionLevel(req.permissionLevel == null ? "READ" : req.permissionLevel);
        d.setSslEnabled(Boolean.TRUE.equals(req.sslEnabled) ? 1 : 0);
        d.setClusterMode(Boolean.TRUE.equals(req.clusterMode) ? 1 : 0);
        d.setEnvGroup(req.envGroup == null ? "dev" : req.envGroup);
        d.setRemark(req.remark);
        d.setCreatedBy(cu == null ? "system" : cu.username());
        d.setCreatedAt(LocalDateTime.now());
        d.setUpdatedAt(LocalDateTime.now());
        d.setDeleted(0);
        return DatasourceDTO.View.from(repository.save(d));
    }

    @Transactional
    public DatasourceDTO.View update(Long id, DatasourceDTO.UpdateRequest req) {
        Datasource d = getOrThrow(id);
        // 任何会改变实际连接行为的字段变化都要 evict 缓存的连接池/客户端，
        // 否则缓存里的 HikariDataSource / RedisClient 仍指向旧主机端口。
        boolean connectionChanged = false;
        if (!eq(d.getHost(), req.host)) connectionChanged = true;
        if (!eq(d.getPort(), req.port)) connectionChanged = true;
        if (!eq(d.getUsername(), req.username)) connectionChanged = true;
        if (!eq(d.getDefaultDb(), req.defaultDb)) connectionChanged = true;
        if (!eq(d.getDbType(), req.dbType == null ? null : req.dbType.toUpperCase())) connectionChanged = true;

        d.setName(req.name);
        d.setDbType(req.dbType.toUpperCase());
        d.setHost(req.host);
        d.setPort(req.port);
        d.setUsername(req.username);
        if (req.password != null && !req.password.isBlank()) {
            d.setPasswordEncrypted(crypto.encrypt(req.password));
            connectionChanged = true;
        }
        d.setDefaultDb(req.defaultDb);
        if (req.permissionLevel != null) d.setPermissionLevel(req.permissionLevel);
        if (req.sslEnabled != null) {
            int newSsl = Boolean.TRUE.equals(req.sslEnabled) ? 1 : 0;
            if (d.getSslEnabled() == null || d.getSslEnabled() != newSsl) {
                d.setSslEnabled(newSsl);
                connectionChanged = true;
            }
        }
        if (req.clusterMode != null) {
            int newCluster = Boolean.TRUE.equals(req.clusterMode) ? 1 : 0;
            if (d.getClusterMode() == null || d.getClusterMode() != newCluster) {
                d.setClusterMode(newCluster);
                connectionChanged = true;
            }
        }
        if (req.envGroup != null) d.setEnvGroup(req.envGroup);
        d.setRemark(req.remark);
        d.setUpdatedAt(LocalDateTime.now());
        Datasource saved = repository.save(d);

        if (connectionChanged) {
            poolManager.evict(id);
            if (redisManager != null) redisManager.evict(id);
        }
        return DatasourceDTO.View.from(saved);
    }

    private static boolean eq(Object a, Object b) {
        return a == null ? b == null : a.equals(b);
    }

    @Transactional
    public void delete(Long id) {
        Datasource d = getOrThrow(id);
        d.setDeleted(1);
        d.setUpdatedAt(LocalDateTime.now());
        repository.save(d);
        poolManager.evict(id);
        if (redisManager != null) redisManager.evict(id);
    }

    public DatasourceDTO.TestResult testNew(DatasourceDTO.CreateRequest req) {
        DatasourceDTO.TestResult result;
        if ("REDIS".equalsIgnoreCase(req.dbType)) {
            var r = redisManager.test(req.host, req.port, req.username, req.password,
                    req.defaultDb,
                    Boolean.TRUE.equals(req.sslEnabled),
                    Boolean.TRUE.equals(req.clusterMode));
            result = new DatasourceDTO.TestResult(r.success(), r.latencyMs(), r.message());
        } else {
            result = poolManager.test(req.dbType, req.host, req.port,
                    req.username, req.password, req.defaultDb, Boolean.TRUE.equals(req.sslEnabled));
        }
        auditLogService.logConnectionTest(null, req.name, result.success, result.success ? null : result.message);
        return result;
    }

    public DatasourceDTO.TestResult testExisting(Long id) {
        Datasource d = getOrThrow(id);
        String password = crypto.decrypt(d.getPasswordEncrypted());
        boolean ssl = d.getSslEnabled() != null && d.getSslEnabled() == 1;
        boolean cluster = d.getClusterMode() != null && d.getClusterMode() == 1;
        DatasourceDTO.TestResult result;
        if ("REDIS".equalsIgnoreCase(d.getDbType())) {
            var r = redisManager.test(d.getHost(), d.getPort(), d.getUsername(), password,
                    d.getDefaultDb(), ssl, cluster);
            result = new DatasourceDTO.TestResult(r.success(), r.latencyMs(), r.message());
        } else {
            result = poolManager.test(d.getDbType(), d.getHost(), d.getPort(),
                    d.getUsername(), password, d.getDefaultDb(), ssl);
        }
        auditLogService.logConnectionTest(d.getId(), d.getName(), result.success, result.success ? null : result.message);
        return result;
    }
}
