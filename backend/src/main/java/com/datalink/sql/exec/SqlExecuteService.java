package com.datalink.sql.exec;

import com.datalink.audit.AuditLogService;
import com.datalink.common.AuthContext;
import com.datalink.common.BusinessException;
import com.datalink.common.ConcurrencyGuard;
import com.datalink.datasource.ConnectionPoolManager;
import com.datalink.datasource.Datasource;
import com.datalink.datasource.DatasourceService;
import com.datalink.sql.check.SqlCheckService;
import com.datalink.sql.check.SqlIssue;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.sql.DataSource;
import java.sql.*;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

@Service
public class SqlExecuteService {
    private static final Logger log = LoggerFactory.getLogger(SqlExecuteService.class);

    private final DatasourceService datasourceService;
    private final ConnectionPoolManager poolManager;
    private final SqlCheckService checkService;
    private final AuditLogService auditLogService;
    private final ConcurrencyGuard guard;
    private final int defaultMaxRows;
    private final int hardMaxRows;
    private final int timeoutSeconds;
    private final long maxResultBytes;

    public SqlExecuteService(DatasourceService datasourceService,
                             ConnectionPoolManager poolManager,
                             SqlCheckService checkService,
                             AuditLogService auditLogService,
                             ConcurrencyGuard guard,
                             @Value("${datalink.query.default-max-rows}") int defaultMaxRows,
                             @Value("${datalink.query.hard-max-rows}") int hardMaxRows,
                             @Value("${datalink.query.timeout-seconds}") int timeoutSeconds,
                             @Value("${datalink.query.max-result-bytes}") long maxResultBytes) {
        this.datasourceService = datasourceService;
        this.poolManager = poolManager;
        this.checkService = checkService;
        this.auditLogService = auditLogService;
        this.guard = guard;
        this.defaultMaxRows = defaultMaxRows;
        this.hardMaxRows = hardMaxRows;
        this.timeoutSeconds = timeoutSeconds;
        this.maxResultBytes = maxResultBytes;
    }

    public ExecuteResult execute(Long datasourceId, String sql, Integer maxRows) {
        if (sql == null || sql.isBlank()) throw new BusinessException("SQL 不能为空");
        Datasource ds = datasourceService.getOrThrow(datasourceId);
        // SQL 编辑器只面向关系型数据源；Redis 走「Redis 控制台」
        if ("REDIS".equalsIgnoreCase(ds.getDbType())) {
            throw new BusinessException(400,
                    "数据源 " + ds.getName() + " 是 Redis 类型，请到「Redis 控制台」执行命令");
        }

        SqlCheckService.CheckResult check = checkService.check(sql);
        if (check.parseError != null) {
            ExecuteResult r = new ExecuteResult();
            r.success = false;
            r.errorMessage = check.parseError;
            r.checkResult = check;
            auditLogService.logSqlExecution(ds.getId(), ds.getName(), sql, null, 0, "FAILED", check.parseError);
            return r;
        }
        if (check.hasError) {
            ExecuteResult r = new ExecuteResult();
            r.success = false;
            r.errorMessage = "SQL 检测未通过，存在错误级别问题";
            r.checkResult = check;
            String firstError = check.issues.stream()
                    .filter(i -> i.getLevel() == SqlIssue.Level.ERROR)
                    .findFirst().map(SqlIssue::getMessage).orElse("blocked by rule");
            auditLogService.logSqlExecution(ds.getId(), ds.getName(), sql, null, 0, "BLOCKED", firstError);
            return r;
        }

        enforcePermission(ds, sql);

        int limit = maxRows == null || maxRows <= 0
                ? defaultMaxRows
                : Math.min(maxRows, hardMaxRows);

        long start = System.currentTimeMillis();
        ExecuteResult result = new ExecuteResult();
        result.checkResult = check;

        // 平台并发护栏 —— 限制每用户 + 全局
        AuthContext.CurrentUser cu = AuthContext.get();
        String username = cu == null ? "anonymous" : cu.username();
        // 注意：poolManager.getOrCreate() 放进 try 内，HikariCP PoolInitializationException 才能被 catch 到
        try (var permit = guard.acquire(username, "execute");
             Connection conn = poolManager.getOrCreate(ds).getConnection();
             Statement stmt = conn.createStatement()) {
            stmt.setQueryTimeout(timeoutSeconds);
            stmt.setMaxRows(limit);
            boolean isResultSet = stmt.execute(sql);
            if (isResultSet) {
                try (ResultSet rs = stmt.getResultSet()) {
                    populateRows(rs, result, limit);
                }
                result.statementType = "QUERY";
            } else {
                result.affectedRows = stmt.getUpdateCount();
                result.statementType = "UPDATE";
            }
            result.success = true;
            int elapsed = (int) (System.currentTimeMillis() - start);
            result.executionTimeMs = elapsed;
            auditLogService.logSqlExecution(ds.getId(), ds.getName(), sql,
                    result.affectedRows == null ? (result.rows == null ? 0 : result.rows.size()) : result.affectedRows,
                    elapsed, "SUCCESS", null);
        } catch (BusinessException be) {
            // 并发限流 / 权限 → 直接返回，不当 SQLException 处理
            int elapsed = (int) (System.currentTimeMillis() - start);
            result.success = false;
            result.errorMessage = be.getMessage();
            result.executionTimeMs = elapsed;
            auditLogService.logSqlExecution(ds.getId(), ds.getName(), sql, null, elapsed,
                    be.getCode() == 429 ? "RATE_LIMITED" : "FAILED", be.getMessage());
        } catch (SQLException e) {
            int elapsed = (int) (System.currentTimeMillis() - start);
            result.success = false;
            result.errorMessage = e.getMessage();
            result.executionTimeMs = elapsed;
            String status = e.getMessage() != null && e.getMessage().toLowerCase(Locale.ROOT).contains("timeout")
                    ? "TIMEOUT" : "FAILED";
            auditLogService.logSqlExecution(ds.getId(), ds.getName(), sql, null, elapsed, status, e.getMessage());
            log.warn("execute failed on ds={}: {}", ds.getId(), e.getMessage());
        } catch (RuntimeException e) {
            // HikariCP PoolInitializationException / driver unchecked 异常；走业务失败分支而非 500
            int elapsed = (int) (System.currentTimeMillis() - start);
            result.success = false;
            result.errorMessage = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
            result.executionTimeMs = elapsed;
            auditLogService.logSqlExecution(ds.getId(), ds.getName(), sql, null, elapsed, "FAILED",
                    result.errorMessage);
            log.warn("execute runtime error on ds={}: {}", ds.getId(), result.errorMessage);
        }
        return result;
    }

    private void populateRows(ResultSet rs, ExecuteResult result, int limit) throws SQLException {
        ResultSetMetaData md = rs.getMetaData();
        int colCount = md.getColumnCount();
        List<ColumnMeta> cols = new ArrayList<>(colCount);
        for (int i = 1; i <= colCount; i++) {
            cols.add(new ColumnMeta(md.getColumnLabel(i), md.getColumnTypeName(i)));
        }
        result.columns = cols;
        List<List<Object>> rows = new ArrayList<>();
        int count = 0;
        long byteSize = 0;
        boolean byteLimitHit = false;
        while (rs.next() && count < limit) {
            List<Object> row = new ArrayList<>(colCount);
            long rowBytes = 0;
            for (int i = 1; i <= colCount; i++) {
                Object v = rs.getObject(i);
                if (v == null) {
                    row.add(null);
                } else if (v instanceof Number || v instanceof Boolean) {
                    row.add(v);
                    rowBytes += 16;
                } else {
                    String s = v.toString();
                    row.add(s);
                    rowBytes += (long) s.length() * 2L;   // approx UTF-16 in JVM
                }
            }
            // 字节上限保护：第一行不限（保证起码能返回一行）
            if (count > 0 && byteSize + rowBytes > maxResultBytes) {
                byteLimitHit = true;
                break;
            }
            rows.add(row);
            byteSize += rowBytes;
            count++;
        }
        result.rows = rows;
        result.bytesSize = byteSize;
        result.truncated = byteLimitHit || (count >= limit && rs.next());
        result.truncationReason = byteLimitHit
                ? String.format("结果集字节超过上限 %.1f MiB，已截断在第 %d 行",
                        maxResultBytes / 1024.0 / 1024.0, count)
                : (result.truncated ? "已达行数上限" : null);
    }

    // 防绕过的权限检查：
    //  1) 用 JSqlParser 解析 SQL 按 Statement 类型判定（能识别块注释、CTE 前缀的 UPDATE 等）
    //  2) 兜底：剥离注释 + 字符串字面量后做关键字扫描，防止解析器漏过的方言
    //  3) EXPLAIN/DESC/SHOW/ANALYZE 等只读分析语句直接放行
    //  4) DDL 权限放过一切；WRITE 权限放过 SELECT/写；READ 仅放过 SELECT
    private void enforcePermission(Datasource ds, String sql) {
        String level = ds.getPermissionLevel() == null ? "READ" : ds.getPermissionLevel().toUpperCase();
        if ("DDL".equals(level)) return;
        // 只读分析命令放行：EXPLAIN UPDATE/DELETE 也是只读的，不应被关键字兜底误判
        String firstToken = stripSqlComments(sql).trim().toUpperCase(Locale.ROOT);
        if (firstToken.startsWith("EXPLAIN ") || firstToken.startsWith("EXPLAIN(")
                || firstToken.startsWith("DESC ") || firstToken.startsWith("DESCRIBE ")
                || firstToken.startsWith("SHOW ") || firstToken.equals("SHOW")) {
            return;
        }

        boolean isWrite = false;
        boolean isDdl = false;

        try {
            net.sf.jsqlparser.statement.Statement stmt =
                    net.sf.jsqlparser.parser.CCJSqlParserUtil.parse(sql);
            if (stmt instanceof net.sf.jsqlparser.statement.update.Update
                    || stmt instanceof net.sf.jsqlparser.statement.delete.Delete
                    || stmt instanceof net.sf.jsqlparser.statement.insert.Insert
                    || stmt instanceof net.sf.jsqlparser.statement.merge.Merge) {
                isWrite = true;
            }
            if (stmt instanceof net.sf.jsqlparser.statement.drop.Drop
                    || stmt instanceof net.sf.jsqlparser.statement.truncate.Truncate
                    || stmt instanceof net.sf.jsqlparser.statement.alter.Alter
                    || stmt instanceof net.sf.jsqlparser.statement.create.table.CreateTable
                    || stmt instanceof net.sf.jsqlparser.statement.create.view.CreateView
                    || stmt instanceof net.sf.jsqlparser.statement.create.index.CreateIndex
                    || stmt instanceof net.sf.jsqlparser.statement.create.schema.CreateSchema) {
                isDdl = true;
            }
        } catch (Exception ignore) {
            // parse 失败不代表安全 —— 走关键字兜底
        }

        // 关键字兜底：剥离注释 + 字符串字面量 后扫描有空格边界的写/DDL 关键字组合
        String stripped = stripStringLiterals(stripSqlComments(sql));
        String upper = (" " + stripped.replaceAll("\\s+", " ").toUpperCase(Locale.ROOT) + " ");
        if (!isWrite) {
            for (String t : WRITE_TOKENS) if (upper.contains(t)) { isWrite = true; break; }
        }
        if (!isDdl) {
            for (String t : DDL_TOKENS) if (upper.contains(t)) { isDdl = true; break; }
            if (!isDdl && looksLikeSelectInto(upper)) isDdl = true;
        }

        if ("READ".equals(level) && (isWrite || isDdl)) {
            throw new BusinessException(403, "数据源权限为只读，禁止执行写或 DDL 操作");
        }
        if ("WRITE".equals(level) && isDdl) {
            throw new BusinessException(403, "数据源权限为读写，禁止执行 DDL 操作");
        }
    }

    private static final String[] WRITE_TOKENS = {
            " UPDATE ", " DELETE FROM ", " INSERT INTO ", " MERGE INTO ", " REPLACE INTO "
    };
    private static final String[] DDL_TOKENS = {
            " DROP TABLE ", " DROP INDEX ", " DROP DATABASE ", " DROP SCHEMA ", " DROP VIEW ",
            " TRUNCATE ", " ALTER TABLE ", " ALTER DATABASE ", " ALTER SCHEMA ",
            " CREATE TABLE ", " CREATE INDEX ", " CREATE VIEW ", " CREATE SCHEMA ",
            " RENAME TABLE ",
            " SELECT INTO ",       // PG: SELECT INTO new_table（CTAS DDL）
            " INTO TABLE "         // 部分方言的 SELECT ... INTO TABLE foo
    };

    // 更进一步：JSqlParser 把 PG 的 `SELECT ... INTO new_tbl FROM ...` 解析成 Select
    // 但语义是建表。专门检测：含 SELECT 同时含 " INTO <ident> " 且不是 INSERT INTO
    static boolean looksLikeSelectInto(String upperPadded) {
        if (!upperPadded.contains(" SELECT ")) return false;
        if (upperPadded.contains(" INSERT INTO ")) return false;   // 只是 INSERT
        // 简单匹配 " INTO <非 SELECT 关键字> "
        int idx = upperPadded.indexOf(" INTO ");
        return idx > 0;
    }

    private static String stripSqlComments(String sql) {
        if (sql == null) return "";
        return sql.replaceAll("(?s)/\\*.*?\\*/", " ")
                  .replaceAll("--[^\n]*", " ")
                  .replaceAll("(?m)^\\s*#[^\n]*", " ");
    }

    /** 把 '...'  "..."  `...` 字符串字面量替换为空格，避免诸如 SELECT 'go INTO production' 被误判为 DDL */
    private static String stripStringLiterals(String sql) {
        if (sql == null) return "";
        StringBuilder out = new StringBuilder(sql.length());
        char quote = 0;
        boolean escape = false;
        for (int i = 0; i < sql.length(); i++) {
            char c = sql.charAt(i);
            if (escape) { escape = false; continue; }
            if (quote != 0) {
                if (c == '\\') { escape = true; continue; }
                if (c == quote) { quote = 0; out.append(' '); continue; }
                continue;   // 字面量内字符吃掉
            }
            if (c == '\'' || c == '"' || c == '`') { quote = c; out.append(' '); continue; }
            out.append(c);
        }
        return out.toString();
    }

    public static class ExecuteResult {
        public boolean success;
        public String statementType;
        public List<ColumnMeta> columns;
        public List<List<Object>> rows;
        public Integer affectedRows;
        public Integer executionTimeMs;
        public boolean truncated;
        public String truncationReason;
        public Long bytesSize;
        public String errorMessage;
        public SqlCheckService.CheckResult checkResult;
    }

    public record ColumnMeta(String name, String type) {}
}
