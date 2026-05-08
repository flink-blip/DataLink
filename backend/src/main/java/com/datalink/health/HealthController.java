package com.datalink.health;

import com.datalink.audit.AuditLogService;
import com.datalink.common.ApiResponse;
import com.datalink.common.ConcurrencyGuard;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import javax.sql.DataSource;
import java.lang.management.ManagementFactory;
import java.sql.Connection;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 平台自身健康 / 容量观测点。
 * /api/health 是 publicly accessible（JwtAuthFilter 已放行 /api/health 前缀）。
 */
@RestController
@RequestMapping("/api/health")
public class HealthController {
    private final DataSource metaDataSource;
    private final ConcurrencyGuard guard;
    private final AuditLogService auditLogService;
    private final Instant startup = Instant.now();

    public HealthController(DataSource metaDataSource, ConcurrencyGuard guard, AuditLogService auditLogService) {
        this.metaDataSource = metaDataSource;
        this.guard = guard;
        this.auditLogService = auditLogService;
    }

    @GetMapping
    public ApiResponse<Map<String, Object>> health() {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("status", "UP");
        data.put("uptime", Duration.between(startup, Instant.now()).toString());
        data.put("timestamp", Instant.now().toString());

        // JVM 内存
        Runtime rt = Runtime.getRuntime();
        long heapUsed = rt.totalMemory() - rt.freeMemory();
        Map<String, Object> jvm = new LinkedHashMap<>();
        jvm.put("heapUsedMB", heapUsed / 1024 / 1024);
        jvm.put("heapTotalMB", rt.totalMemory() / 1024 / 1024);
        jvm.put("heapMaxMB", rt.maxMemory() / 1024 / 1024);
        jvm.put("availableProcessors", rt.availableProcessors());
        jvm.put("threads", ManagementFactory.getThreadMXBean().getThreadCount());
        data.put("jvm", jvm);

        // 平台并发
        Map<String, Object> conc = new LinkedHashMap<>();
        conc.put("activeGlobal", guard.activeGlobal());
        conc.put("globalLimit", guard.globalLimit());
        conc.put("activeUsers", guard.activeUsers());
        data.put("concurrency", conc);

        // 审计队列
        Map<String, Object> audit = new LinkedHashMap<>();
        audit.put("queueSize", auditLogService.getQueueSize());
        audit.put("queueCapacity", auditLogService.getQueueCapacity());
        audit.put("droppedTotal", auditLogService.getDroppedCount());
        data.put("audit", audit);

        // 元数据库连通性
        Map<String, Object> meta = new LinkedHashMap<>();
        try (Connection c = metaDataSource.getConnection()) {
            meta.put("status", c.isValid(2) ? "UP" : "INVALID");
        } catch (Exception e) {
            meta.put("status", "DOWN");
            meta.put("error", e.getMessage());
            data.put("status", "DEGRADED");
        }
        data.put("metaDb", meta);

        return ApiResponse.ok(data);
    }
}
