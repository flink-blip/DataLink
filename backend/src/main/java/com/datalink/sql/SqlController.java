package com.datalink.sql;

import com.datalink.common.ApiResponse;
import com.datalink.datasource.ConnectionPoolManager;
import com.datalink.datasource.Datasource;
import com.datalink.datasource.DatasourceService;
import com.datalink.sql.check.SqlCheckService;
import com.datalink.sql.exec.SqlExecuteService;
import com.datalink.sql.preview.SqlPreviewService;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import org.springframework.web.bind.annotation.*;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.ResultSet;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

@RestController
@RequestMapping("/api/sql")
public class SqlController {
    private final SqlCheckService checkService;
    private final SqlExecuteService executeService;
    private final SqlPreviewService previewService;
    private final DatasourceService datasourceService;
    private final ConnectionPoolManager poolManager;

    public SqlController(SqlCheckService checkService, SqlExecuteService executeService,
                         SqlPreviewService previewService,
                         DatasourceService datasourceService, ConnectionPoolManager poolManager) {
        this.checkService = checkService;
        this.executeService = executeService;
        this.previewService = previewService;
        this.datasourceService = datasourceService;
        this.poolManager = poolManager;
    }

    @PostMapping("/check")
    public ApiResponse<SqlCheckService.CheckResult> check(@RequestBody CheckRequest req) {
        return ApiResponse.ok(checkService.check(req.sql));
    }

    @PostMapping("/preview")
    public ApiResponse<SqlPreviewService.PreviewResult> preview(@RequestBody ExecuteRequest req) {
        return ApiResponse.ok(previewService.preview(req.datasourceId, req.sql));
    }

    @PostMapping("/execute")
    public ApiResponse<SqlExecuteService.ExecuteResult> execute(@RequestBody ExecuteRequest req) {
        return ApiResponse.ok(executeService.execute(req.datasourceId, req.sql, req.maxRows));
    }

    @GetMapping("/metadata/{datasourceId}/databases")
    public ApiResponse<Map<String, Object>> databases(@PathVariable Long datasourceId) throws Exception {
        Datasource ds = datasourceService.getOrThrow(datasourceId);
        DataSource live = poolManager.getOrCreate(ds);
        boolean isPg = isPg(ds);
        Set<String> mysqlSystem = Set.of("information_schema", "mysql", "performance_schema", "sys");
        Set<String> pgSystem = Set.of("template0", "template1", "postgres", "rdsadmin");
        Map<String, Object> result = new HashMap<>();
        try (Connection conn = live.getConnection()) {
            DatabaseMetaData md = conn.getMetaData();
            List<Map<String, Object>> dbs = new ArrayList<>();
            try (ResultSet rs = md.getCatalogs()) {
                while (rs.next()) {
                    String name = rs.getString("TABLE_CAT");
                    if (name == null || name.isBlank()) continue;   // PG 某些场景 TABLE_CAT 为 null
                    boolean sys = isPg
                            ? pgSystem.contains(name.toLowerCase())
                            : mysqlSystem.contains(name.toLowerCase());
                    Map<String, Object> d = new LinkedHashMap<>();
                    d.put("name", name);
                    d.put("system", sys);
                    dbs.add(d);
                }
            }
            String defaultDb = ds.getDefaultDb() == null ? conn.getCatalog() : ds.getDefaultDb();
            result.put("databases", dbs);
            result.put("default", defaultDb);
        }
        return ApiResponse.ok(result);
    }

    @GetMapping("/metadata/{datasourceId}")
    public ApiResponse<Map<String, Object>> metadata(@PathVariable Long datasourceId,
                                                     @RequestParam(required = false) String database) throws Exception {
        Datasource ds = datasourceService.getOrThrow(datasourceId);
        DataSource live = poolManager.getOrCreate(ds);
        boolean isPg = isPg(ds);
        Map<String, Object> result = new HashMap<>();
        try (Connection conn = live.getConnection()) {
            DatabaseMetaData md = conn.getMetaData();
            String catalog = database != null && !database.isBlank()
                    ? database
                    : (ds.getDefaultDb() == null ? conn.getCatalog() : ds.getDefaultDb());
            // PG 默认用 public schema；MySQL 不用 schema 维度
            String schemaPattern = isPg ? "public" : null;
            List<Map<String, Object>> tables = new ArrayList<>();
            try (ResultSet rs = md.getTables(catalog, schemaPattern, "%", new String[]{"TABLE", "VIEW"})) {
                while (rs.next()) {
                    Map<String, Object> t = new HashMap<>();
                    t.put("name", rs.getString("TABLE_NAME"));
                    t.put("type", rs.getString("TABLE_TYPE"));
                    t.put("comment", rs.getString("REMARKS"));
                    tables.add(t);
                }
            }
            result.put("database", catalog);
            result.put("schema", schemaPattern);
            result.put("tables", tables);
        }
        return ApiResponse.ok(result);
    }

    @GetMapping("/metadata/{datasourceId}/table/{tableName}")
    public ApiResponse<Map<String, Object>> tableDetail(@PathVariable Long datasourceId,
                                                        @PathVariable String tableName,
                                                        @RequestParam(required = false) String database) throws Exception {
        Datasource ds = datasourceService.getOrThrow(datasourceId);
        DataSource live = poolManager.getOrCreate(ds);
        boolean isPg = isPg(ds);
        Map<String, Object> result = new HashMap<>();
        try (Connection conn = live.getConnection()) {
            DatabaseMetaData md = conn.getMetaData();
            String catalog = database != null && !database.isBlank()
                    ? database
                    : (ds.getDefaultDb() == null ? conn.getCatalog() : ds.getDefaultDb());
            String schemaPattern = isPg ? "public" : null;

            List<Map<String, Object>> columns = new ArrayList<>();
            try (ResultSet rs = md.getColumns(catalog, schemaPattern, tableName, "%")) {
                while (rs.next()) {
                    Map<String, Object> c = new LinkedHashMap<>();
                    c.put("name", rs.getString("COLUMN_NAME"));
                    c.put("type", rs.getString("TYPE_NAME"));
                    c.put("size", rs.getInt("COLUMN_SIZE"));
                    c.put("nullable", "YES".equals(rs.getString("IS_NULLABLE")));
                    c.put("default", rs.getString("COLUMN_DEF"));
                    c.put("comment", rs.getString("REMARKS"));
                    columns.add(c);
                }
            }

            Set<String> pkCols = new HashSet<>();
            try (ResultSet rs = md.getPrimaryKeys(catalog, schemaPattern, tableName)) {
                while (rs.next()) pkCols.add(rs.getString("COLUMN_NAME"));
            }
            for (Map<String, Object> c : columns) {
                c.put("primaryKey", pkCols.contains(c.get("name")));
            }

            Map<String, Map<String, Object>> idxByName = new LinkedHashMap<>();
            try (ResultSet rs = md.getIndexInfo(catalog, schemaPattern, tableName, false, true)) {
                while (rs.next()) {
                    String idxName = rs.getString("INDEX_NAME");
                    if (idxName == null) continue;
                    boolean unique = !rs.getBoolean("NON_UNIQUE");
                    String colName = rs.getString("COLUMN_NAME");
                    Map<String, Object> idx = idxByName.get(idxName);
                    if (idx == null) {
                        idx = new LinkedHashMap<>();
                        idx.put("name", idxName);
                        idx.put("unique", unique);
                        idx.put("columns", new ArrayList<String>());
                        idxByName.put(idxName, idx);
                    }
                    @SuppressWarnings("unchecked")
                    List<String> cols = (List<String>) idx.get("columns");
                    cols.add(colName);
                }
            }

            result.put("name", tableName);
            result.put("database", catalog);
            result.put("columns", columns);
            result.put("indexes", new ArrayList<>(idxByName.values()));
        }
        return ApiResponse.ok(result);
    }

    @PostMapping("/explain")
    public ApiResponse<SqlExecuteService.ExecuteResult> explain(@RequestBody ExecuteRequest req) {
        String sql = req.sql == null ? "" : req.sql.trim();
        if (sql.endsWith(";")) sql = sql.substring(0, sql.length() - 1);
        return ApiResponse.ok(executeService.execute(req.datasourceId, "EXPLAIN " + sql, 1000));
    }

    private boolean isPg(Datasource ds) {
        String t = ds.getDbType();
        return t != null && (t.equalsIgnoreCase("POSTGRESQL") || t.equalsIgnoreCase("POSTGRES"));
    }

    public static class CheckRequest {
        @NotBlank public String sql;
    }

    public static class ExecuteRequest {
        @NotNull public Long datasourceId;
        @NotBlank public String sql;
        public Integer maxRows;
    }
}
