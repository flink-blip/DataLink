package com.datalink.audit;

import com.datalink.common.AuthContext;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

/**
 * 审计日志服务 —— 写入异步化以避免审计 DB 慢拖累所有 SQL 执行路径。
 *
 *  生产路径：调用方（业务线程）→ enqueue() 入内存队列 → 立即返回
 *  消费路径：单独后台线程批量 saveAll → 元数据库
 *
 *  队列满时丢最老的 + 计数 dropped；服务停止时尽量 flush 剩余日志。
 */
@Service
public class AuditLogService {
    private static final Logger log = LoggerFactory.getLogger(AuditLogService.class);

    private final AuditLogRepository repo;
    private final int queueCapacity;
    private final int batchSize;
    private final int retentionDays;

    private BlockingQueue<AuditLog> queue;
    private Thread writer;
    private volatile boolean running;
    private final AtomicLong dropped = new AtomicLong(0);

    public AuditLogService(AuditLogRepository repo,
                           @Value("${datalink.audit.async-queue-capacity}") int queueCapacity,
                           @Value("${datalink.audit.async-batch-size}") int batchSize,
                           @Value("${datalink.audit.retention-days}") int retentionDays) {
        this.repo = repo;
        this.queueCapacity = queueCapacity;
        this.batchSize = batchSize;
        this.retentionDays = retentionDays;
    }

    /**
     * 定时清理超期审计日志。默认每天 04:00:00 执行（cron 来自 application.yml）。
     * 分批 DELETE LIMIT 1000 + 每批 sleep 50ms，避免单事务锁表过久 / 主从复制延迟尖刺。
     * 单次任务最多删 100 万行后退出，剩下的留给下一天清理。
     */
    @Scheduled(cron = "${datalink.audit.cleanup-cron}")
    public void cleanupOldLogs() {
        LocalDateTime cutoff = LocalDateTime.now().minusDays(retentionDays);
        long total = 0;
        int rounds = 0;
        try {
            int batch;
            do {
                batch = repo.deleteOlderThanLimit(cutoff, 1000);
                total += batch;
                rounds++;
                if (batch > 0) {
                    try { Thread.sleep(50); }
                    catch (InterruptedException e) { Thread.currentThread().interrupt(); break; }
                }
            } while (batch >= 1000 && rounds < 1000);    // 上限 1000 轮 = 100w 条/天
            log.info("audit cleanup: removed {} entries older than {} (retention={}d, rounds={})",
                    total, cutoff, retentionDays, rounds);
        } catch (Exception e) {
            log.error("audit cleanup failed after {} rounds, deleted {}: {}", rounds, total, e.toString(), e);
        }
    }

    @PostConstruct
    public void start() {
        this.queue = new ArrayBlockingQueue<>(queueCapacity);
        this.running = true;
        this.writer = new Thread(this::writerLoop, "datalink-audit-writer");
        this.writer.setDaemon(true);
        this.writer.start();
        log.info("audit writer started: capacity={} batch={}", queueCapacity, batchSize);
    }

    @PreDestroy
    public void stop() {
        running = false;
        if (writer != null) writer.interrupt();
        // 关停时尽力 flush
        try {
            List<AuditLog> remaining = new ArrayList<>();
            queue.drainTo(remaining);
            if (!remaining.isEmpty()) {
                repo.saveAll(remaining);
                log.info("flushed {} pending audit logs on shutdown", remaining.size());
            }
        } catch (Exception e) {
            log.warn("audit shutdown flush failed: {}", e.toString());
        }
    }

    private void writerLoop() {
        List<AuditLog> batch = new ArrayList<>();
        while (running || !queue.isEmpty()) {
            try {
                AuditLog first = queue.poll(200, TimeUnit.MILLISECONDS);
                if (first == null) continue;
                batch.add(first);
                queue.drainTo(batch, batchSize - 1);
                repo.saveAll(batch);
            } catch (InterruptedException e) {
                if (!running) break;
            } catch (Exception e) {
                // 整批写失败：计入 dropped，避免下游统计被误解为未丢
                int lost = batch.size();
                long total = dropped.addAndGet(lost);
                log.warn("audit batch save failed: {} (lost={}, total dropped={})",
                        e.toString(), lost, total);
            } finally {
                batch.clear();
            }
        }
    }

    private final Object enqueueLock = new Object();

    private void enqueue(AuditLog entry) {
        if (queue == null) {
            // PostConstruct 还没跑完的极端竞态，直接写入，避免丢日志
            repo.save(entry);
            return;
        }
        if (queue.offer(entry)) return;
        // 队列满 → 在锁内做 poll-then-offer，避免多线程间隙互相抢插槽
        synchronized (enqueueLock) {
            if (queue.offer(entry)) return;             // 锁前已经被人腾出
            AuditLog discarded = queue.poll();          // 丢最老一条
            if (discarded != null) {
                long total = dropped.incrementAndGet();
                if (total % 100 == 1) {
                    log.warn("audit queue saturated, dropped {} logs in total (latest={}/{})",
                            total, queue.size(), queueCapacity);
                }
            }
            if (!queue.offer(entry)) {
                // 仍塞不进 → 直接放弃这条，继续累加 dropped
                dropped.incrementAndGet();
            }
        }
    }

    public void logLogin(String username, String ip, boolean success, String error) {
        AuditLog log = new AuditLog();
        log.setUsername(username);
        log.setClientIp(ip);
        log.setActionType("LOGIN");
        log.setStatus(success ? "SUCCESS" : "FAILED");
        log.setErrorMessage(error);
        log.setCreatedAt(LocalDateTime.now());
        enqueue(log);
    }

    public void logSqlExecution(Long datasourceId, String datasourceName, String sql,
                                Integer affectedRows, Integer execTimeMs, String status, String error) {
        AuthContext.CurrentUser cu = AuthContext.get();
        AuditLog log = new AuditLog();
        log.setUsername(cu == null ? "anonymous" : cu.username());
        log.setClientIp(cu == null ? null : cu.clientIp());
        log.setDatasourceId(datasourceId);
        log.setDatasourceName(datasourceName);
        log.setActionType("EXECUTE");
        // 按 UTF-8 字节数截断到 64000，给 MySQL TEXT(65535B) 留余量
        log.setSqlText(truncateUtf8(sql, 64000));
        log.setAffectedRows(affectedRows);
        log.setExecutionTimeMs(execTimeMs);
        log.setStatus(status);
        log.setErrorMessage(truncateUtf8(error, 1024));
        log.setCreatedAt(LocalDateTime.now());
        enqueue(log);
    }

    /** 按 UTF-8 字节数截断，避免中文/emoji 撑爆 MySQL TEXT 列 */
    static String truncateUtf8(String s, int maxBytes) {
        if (s == null) return null;
        byte[] bytes = s.getBytes(StandardCharsets.UTF_8);
        if (bytes.length <= maxBytes) return s;
        // 截到 maxBytes 后，向前回退到完整字符边界（避免半个 UTF-8 多字节字符）
        int end = maxBytes;
        while (end > 0 && (bytes[end] & 0xC0) == 0x80) end--;
        return new String(bytes, 0, end, StandardCharsets.UTF_8);
    }

    public void logConnectionTest(Long datasourceId, String datasourceName, boolean success, String error) {
        AuthContext.CurrentUser cu = AuthContext.get();
        AuditLog log = new AuditLog();
        log.setUsername(cu == null ? "anonymous" : cu.username());
        log.setClientIp(cu == null ? null : cu.clientIp());
        log.setDatasourceId(datasourceId);
        log.setDatasourceName(datasourceName);
        log.setActionType("CONNECT_TEST");
        log.setStatus(success ? "SUCCESS" : "FAILED");
        log.setErrorMessage(error);
        log.setCreatedAt(LocalDateTime.now());
        enqueue(log);
    }

    public Page<AuditLog> search(String username, Long datasourceId, String actionType, String status,
                                 String keyword, LocalDateTime from, LocalDateTime to, Pageable pageable) {
        return repo.search(username, datasourceId, actionType, status, keyword, from, to, pageable);
    }

    public long getDroppedCount() { return dropped.get(); }
    public int getQueueSize() { return queue == null ? 0 : queue.size(); }
    public int getQueueCapacity() { return queueCapacity; }
}
