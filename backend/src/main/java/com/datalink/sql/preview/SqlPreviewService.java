package com.datalink.sql.preview;

import com.datalink.common.AuthContext;
import com.datalink.common.BusinessException;
import com.datalink.datasource.ConnectionPoolManager;
import com.datalink.datasource.Datasource;
import com.datalink.datasource.DatasourceService;
import com.datalink.sql.check.SqlCheckService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PreDestroy;
import net.sf.jsqlparser.JSQLParserException;
import net.sf.jsqlparser.parser.CCJSqlParserUtil;
import net.sf.jsqlparser.statement.Statement;
import net.sf.jsqlparser.statement.delete.Delete;
import net.sf.jsqlparser.statement.drop.Drop;
import net.sf.jsqlparser.statement.insert.Insert;
import net.sf.jsqlparser.statement.select.Select;
import net.sf.jsqlparser.statement.truncate.Truncate;
import net.sf.jsqlparser.statement.update.Update;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.*;

/**
 * SQL preview / dry-run estimator.
 *
 * Goals:
 *  - Tell the user how many rows will be touched and how long it might take, BEFORE executing.
 *  - Be cheap on the target database. Never run a full table COUNT(*) blindly.
 *
 * Strategy:
 *  1. EXPLAIN first (works for SELECT/UPDATE/DELETE on MySQL 5.6+, microsecond-cheap).
 *  2. Only if optimizer estimate <= countRowThreshold, run a COUNT(*) for an exact figure.
 *  3. COUNT runs with setQueryTimeout(countTimeoutSeconds) — degrades gracefully on timeout.
 *  4. Per-datasource concurrency cap (Semaphore) prevents N concurrent previews stacking up.
 *  5. Per-SQL result cache (cacheTtlSeconds) avoids repeating the same preview repeatedly.
 *  6. Whole request bounded by overallTimeoutSeconds — caller never waits longer than that.
 */
@Service
public class SqlPreviewService {
    private static final Logger log = LoggerFactory.getLogger(SqlPreviewService.class);

    private final SqlCheckService checkService;
    private final DatasourceService datasourceService;
    private final ConnectionPoolManager poolManager;

    private final int overallTimeoutSec;
    private final int countTimeoutSec;
    private final long countRowThreshold;
    private final int concurrentPerDatasource;
    private final long cacheTtlMs;

    private final ExecutorService executor =
            Executors.newCachedThreadPool(r -> {
                Thread t = new Thread(r, "datalink-preview-" + System.nanoTime());
                t.setDaemon(true);
                return t;
            });

    private final Map<Long, Semaphore> semaphores = new ConcurrentHashMap<>();

    // 预检结果缓存：LRU + 硬上限，避免在 TTL 没到的高 QPS 场景下无限膨胀；
    // 同时 key 含 username，防止权限变更后看到上个用户的缓存结果
    private static final int CACHE_MAX_ENTRIES = 500;
    private final Map<String, CacheEntry> cache = Collections.synchronizedMap(
            new LinkedHashMap<>(256, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, CacheEntry> eldest) {
                    return size() > CACHE_MAX_ENTRIES;
                }
            });

    public SqlPreviewService(SqlCheckService checkService,
                             DatasourceService datasourceService,
                             ConnectionPoolManager poolManager,
                             @Value("${datalink.preview.overall-timeout-seconds}") int overallTimeoutSec,
                             @Value("${datalink.preview.count-timeout-seconds}") int countTimeoutSec,
                             @Value("${datalink.preview.count-row-threshold}") long countRowThreshold,
                             @Value("${datalink.preview.concurrent-per-datasource}") int concurrentPerDatasource,
                             @Value("${datalink.preview.cache-ttl-seconds}") long cacheTtlSec) {
        this.checkService = checkService;
        this.datasourceService = datasourceService;
        this.poolManager = poolManager;
        this.overallTimeoutSec = overallTimeoutSec;
        this.countTimeoutSec = countTimeoutSec;
        this.countRowThreshold = countRowThreshold;
        this.concurrentPerDatasource = concurrentPerDatasource;
        this.cacheTtlMs = cacheTtlSec * 1000L;
    }

    public PreviewResult preview(Long datasourceId, String sql) {
        if (sql == null || sql.isBlank()) throw new BusinessException("SQL 不能为空");
        Datasource pre = datasourceService.getOrThrow(datasourceId);
        if ("REDIS".equalsIgnoreCase(pre.getDbType())) {
            throw new BusinessException(400,
                    "数据源 " + pre.getName() + " 是 Redis 类型，请到「Redis 控制台」执行命令");
        }
        String normalized = sql.trim();
        AuthContext.CurrentUser cu = AuthContext.get();
        String cacheUser = cu == null ? "anon" : cu.username();
        String cacheKey = cacheUser + ":" + datasourceId + ":" + normalized;

        CacheEntry cached = cache.get(cacheKey);
        if (cached != null && System.currentTimeMillis() - cached.timestamp < cacheTtlMs) {
            PreviewResult r = cached.result.copy();
            r.cached = true;
            return r;
        }

        Semaphore sem = semaphores.computeIfAbsent(
                datasourceId, k -> new Semaphore(concurrentPerDatasource, true));

        boolean acquired = false;
        try {
            acquired = sem.tryAcquire(500, TimeUnit.MILLISECONDS);
            if (!acquired) {
                PreviewResult r = quickFallback(normalized, "数据源预检并发已满，已降级为仅语法检测");
                r.degraded = true;
                return r;
            }

            Future<PreviewResult> future = executor.submit(() -> doPreview(datasourceId, normalized));
            try {
                PreviewResult r = future.get(overallTimeoutSec, TimeUnit.SECONDS);
                cache.put(cacheKey, new CacheEntry(System.currentTimeMillis(), r.copy()));
                return r;
            } catch (TimeoutException te) {
                future.cancel(true);
                PreviewResult r = quickFallback(normalized, "预检整体超时（" + overallTimeoutSec + "s），已降级");
                r.degraded = true;
                return r;
            } catch (ExecutionException ee) {
                Throwable cause = ee.getCause() != null ? ee.getCause() : ee;
                log.warn("preview execution failed: {}", cause.toString());
                PreviewResult r = quickFallback(normalized, "预检失败：" + cause.getMessage());
                r.degraded = true;
                return r;
            }
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
            throw new BusinessException("预检被中断");
        } finally {
            if (acquired) sem.release();
        }
    }

    private PreviewResult doPreview(Long datasourceId, String sql) {
        PreviewResult result = new PreviewResult();
        result.checkResult = checkService.check(sql);

        if (result.checkResult.parseError != null) {
            result.statementType = "UNKNOWN";
            result.canExecute = false;
            return result;
        }
        Statement stmt;
        try {
            stmt = CCJSqlParserUtil.parse(sql);
        } catch (JSQLParserException e) {
            result.statementType = "UNKNOWN";
            result.canExecute = false;
            return result;
        }

        result.statementType = classify(stmt);
        Datasource ds = datasourceService.getOrThrow(datasourceId);
        DataSource live = poolManager.getOrCreate(ds);

        boolean isPg = isPg(ds);
        switch (result.statementType) {
            case "SELECT" -> populateForSelect(live, sql, result, isPg);
            case "UPDATE", "DELETE", "INSERT" -> populateForWritable(live, sql, stmt, result, isPg);
            case "DDL" -> {
                result.estimatedRows = null;
                result.rowsConfidence = "na";
                result.warnings.add("DDL 操作，不进行影响范围测算");
            }
            default -> {
                result.estimatedRows = null;
                result.rowsConfidence = "na";
            }
        }

        result.estimatedTimeMs = estimateTime(result.statementType, result.estimatedRows);
        result.canExecute = !result.checkResult.hasError;
        return result;
    }

    private String classify(Statement stmt) {
        if (stmt instanceof Select) return "SELECT";
        if (stmt instanceof Update) return "UPDATE";
        if (stmt instanceof Delete) return "DELETE";
        if (stmt instanceof Insert) return "INSERT";
        if (stmt instanceof Drop || stmt instanceof Truncate) return "DDL";
        String name = stmt.getClass().getSimpleName().toLowerCase(Locale.ROOT);
        if (name.contains("create") || name.contains("alter") || name.contains("rename")) return "DDL";
        return "OTHER";
    }

    private void populateForSelect(DataSource live, String sql, PreviewResult result, boolean isPg) {
        if (isPg) runExplainPg(live, sql, result);
        else      runExplain(live, "EXPLAIN " + sql, result);
        result.rowsConfidence = result.estimatedRows != null ? "estimate" : "unknown";
    }

    private void populateForWritable(DataSource live, String sql, Statement stmt, PreviewResult result, boolean isPg) {
        // INSERT VALUES 直接数括号；EXPLAIN INSERT 仅用于收集 warnings
        if (stmt instanceof Insert && !sql.toUpperCase(Locale.ROOT).contains("SELECT")) {
            int values = countInsertValues(sql);
            if (isPg) runExplainPg(live, sql, result);
            else      runExplain(live, "EXPLAIN " + sql, result);
            result.estimatedRows = values > 0 ? (long) values : null;
            result.rowsConfidence = values > 0 ? "exact" : "unknown";
            return;
        }

        // 1) 始终先 EXPLAIN —— 几乎零负载，给个数量级
        boolean explainOk = isPg
                ? runExplainPg(live, sql, result)
                : runExplain(live, "EXPLAIN " + sql, result);

        // 2) 如果 EXPLAIN 给的估算 <= 阈值，再 COUNT 拿精确值
        Long estimated = result.estimatedRows;
        if (explainOk && estimated != null && estimated <= countRowThreshold) {
            String countSql = buildCountSql(stmt);
            if (countSql != null) {
                Long exact = runCount(live, countSql);
                if (exact != null) {
                    result.estimatedRows = exact;
                    result.rowsConfidence = "exact";
                    return;
                } else {
                    result.warnings.add("精确 COUNT 超时或失败，已使用优化器估算值");
                }
            }
        } else if (explainOk && estimated != null) {
            result.warnings.add(String.format(
                    "估算行数 %d 超过精确测算阈值 %d，仅显示优化器估算（避免拖累数据库）",
                    estimated, countRowThreshold));
        }

        if (result.estimatedRows == null) {
            result.rowsConfidence = "unknown";
        } else if (!"exact".equals(result.rowsConfidence)) {
            result.rowsConfidence = "estimate";
        }
    }

    private boolean isPg(Datasource ds) {
        String t = ds.getDbType();
        return t != null && (t.equalsIgnoreCase("POSTGRESQL") || t.equalsIgnoreCase("POSTGRES"));
    }

    /** PostgreSQL EXPLAIN：用 FORMAT JSON 拿到结构化执行计划，提取 Plan Rows + 全表扫描提示。 */
    private boolean runExplainPg(DataSource live, String sql, PreviewResult result) {
        try (Connection conn = live.getConnection();
             PreparedStatement ps = conn.prepareStatement("EXPLAIN (FORMAT JSON) " + sql)) {
            ps.setQueryTimeout(2);
            try (ResultSet rs = ps.executeQuery()) {
                if (!rs.next()) return false;
                String json = rs.getString(1);
                JsonNode root = new ObjectMapper().readTree(json);
                if (!root.isArray() || root.size() == 0) return false;
                JsonNode plan = root.get(0).path("Plan");
                if (plan.isMissingNode()) return false;
                if (plan.hasNonNull("Plan Rows")) {
                    result.estimatedRows = plan.get("Plan Rows").asLong();
                }
                walkPgPlan(plan, result);
                return true;
            }
        } catch (Exception e) {
            log.debug("PG EXPLAIN failed: {}", e.getMessage());
            return false;
        }
    }

    private void walkPgPlan(JsonNode node, PreviewResult result) {
        String nodeType = node.path("Node Type").asText("");
        String relName  = node.path("Relation Name").asText("");
        if ("Seq Scan".equals(nodeType) && !relName.isEmpty()) {
            result.warnings.add("全表扫描：" + relName + " (Seq Scan)");
        }
        if ("Sort".equals(nodeType)) {
            result.warnings.add("排序节点：可能产生额外开销，确认 ORDER BY 字段索引");
        }
        if (node.has("Plans") && node.get("Plans").isArray()) {
            for (JsonNode child : node.get("Plans")) walkPgPlan(child, result);
        }
    }

    private boolean runExplain(DataSource live, String explainSql, PreviewResult result) {
        try (Connection conn = live.getConnection();
             PreparedStatement ps = conn.prepareStatement(explainSql)) {
            ps.setQueryTimeout(2);
            try (ResultSet rs = ps.executeQuery()) {
                ResultSetMetaData md = rs.getMetaData();
                int rowsIdx = -1, typeIdx = -1, keyIdx = -1, extraIdx = -1, tableIdx = -1;
                for (int i = 1; i <= md.getColumnCount(); i++) {
                    String n = md.getColumnLabel(i).toLowerCase(Locale.ROOT);
                    switch (n) {
                        case "rows" -> rowsIdx = i;
                        case "type" -> typeIdx = i;
                        case "key" -> keyIdx = i;
                        case "extra" -> extraIdx = i;
                        case "table" -> tableIdx = i;
                    }
                }
                long total = 0;
                boolean hadRow = false;
                while (rs.next()) {
                    hadRow = true;
                    if (rowsIdx > 0) {
                        Object v = rs.getObject(rowsIdx);
                        if (v instanceof Number n) total += n.longValue();
                    }
                    String tableName = tableIdx > 0 ? rs.getString(tableIdx) : "?";
                    if (typeIdx > 0) {
                        String t = rs.getString(typeIdx);
                        if ("ALL".equalsIgnoreCase(t)) {
                            result.warnings.add("全表扫描：" + tableName + " (type=ALL)");
                        } else if ("index".equalsIgnoreCase(t)) {
                            result.warnings.add("索引全扫描：" + tableName + " (type=index)");
                        }
                    }
                    if (keyIdx > 0 && rs.getString(keyIdx) == null && tableName != null) {
                        result.warnings.add("未使用索引：" + tableName);
                    }
                    if (extraIdx > 0) {
                        String ex = rs.getString(extraIdx);
                        if (ex != null) {
                            String low = ex.toLowerCase(Locale.ROOT);
                            if (low.contains("using filesort"))
                                result.warnings.add("Using filesort：建议为 ORDER BY 字段加索引");
                            if (low.contains("using temporary"))
                                result.warnings.add("Using temporary：可能产生临时表");
                        }
                    }
                }
                if (hadRow) result.estimatedRows = total;
                return hadRow;
            }
        } catch (Exception e) {
            log.debug("EXPLAIN failed: {}", e.getMessage());
            return false;
        }
    }

    private String buildCountSql(Statement stmt) {
        if (stmt instanceof Update u) {
            String table = u.getTable() == null ? null : u.getTable().toString();
            String where = u.getWhere() == null ? null : u.getWhere().toString();
            return table == null ? null : "SELECT COUNT(*) FROM " + table
                    + (where != null ? " WHERE " + where : "");
        }
        if (stmt instanceof Delete d) {
            String table = d.getTable() == null ? null : d.getTable().toString();
            String where = d.getWhere() == null ? null : d.getWhere().toString();
            return table == null ? null : "SELECT COUNT(*) FROM " + table
                    + (where != null ? " WHERE " + where : "");
        }
        return null;
    }

    private Long runCount(DataSource live, String countSql) {
        try (Connection conn = live.getConnection();
             PreparedStatement ps = conn.prepareStatement(countSql)) {
            ps.setQueryTimeout(countTimeoutSec);
            try (ResultSet rs = ps.executeQuery()) {
                if (rs.next()) return rs.getLong(1);
            }
        } catch (Exception e) {
            log.debug("COUNT bypassed: {}", e.getMessage());
        }
        return null;
    }

    private int countInsertValues(String sql) {
        String upper = sql.toUpperCase(Locale.ROOT);
        int idx = upper.indexOf("VALUES");
        if (idx < 0) return 0;
        int paren = 0, count = 0;
        for (int i = idx; i < sql.length(); i++) {
            char c = sql.charAt(i);
            if (c == '(') { if (paren == 0) count++; paren++; }
            else if (c == ')') paren--;
        }
        return count;
    }

    private Long estimateTime(String type, Long rows) {
        if (rows == null) return null;
        long base;
        if (rows <= 100) base = 8;
        else if (rows <= 1_000) base = 25;
        else if (rows <= 10_000) base = 80;
        else if (rows <= 100_000) base = 350;
        else if (rows <= 1_000_000) base = 1500;
        else base = 6000;
        double mult = switch (type) {
            case "UPDATE", "DELETE" -> 1.6;
            case "INSERT" -> 1.2;
            default -> 1.0;
        };
        return (long) (base * mult);
    }

    /** 当并发满 / 整体超时 / 异常时返回的兜底结果：只跑语法检测，不打数据库。 */
    private PreviewResult quickFallback(String sql, String reason) {
        PreviewResult r = new PreviewResult();
        r.checkResult = checkService.check(sql);
        try {
            Statement stmt = CCJSqlParserUtil.parse(sql);
            r.statementType = classify(stmt);
        } catch (JSQLParserException e) {
            r.statementType = "UNKNOWN";
        }
        r.estimatedRows = null;
        r.rowsConfidence = "unknown";
        r.estimatedTimeMs = null;
        r.warnings.add(reason);
        r.canExecute = !r.checkResult.hasError;
        return r;
    }

    @PreDestroy
    public void shutdown() {
        executor.shutdownNow();
    }

    public static class PreviewResult {
        public SqlCheckService.CheckResult checkResult;
        public String statementType;
        public Long estimatedRows;
        /** exact / estimate / unknown / na */
        public String rowsConfidence;
        public Long estimatedTimeMs;
        public List<String> warnings = new ArrayList<>();
        public boolean canExecute;
        public boolean cached;
        public boolean degraded;

        PreviewResult copy() {
            PreviewResult r = new PreviewResult();
            r.checkResult = this.checkResult;
            r.statementType = this.statementType;
            r.estimatedRows = this.estimatedRows;
            r.rowsConfidence = this.rowsConfidence;
            r.estimatedTimeMs = this.estimatedTimeMs;
            r.warnings = new ArrayList<>(this.warnings);
            r.canExecute = this.canExecute;
            r.cached = this.cached;
            r.degraded = this.degraded;
            return r;
        }
    }

    private record CacheEntry(long timestamp, PreviewResult result) {}
}
