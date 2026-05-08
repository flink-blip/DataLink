package com.datalink.redis;

import com.datalink.common.ApiResponse;
import com.datalink.common.BusinessException;
import com.datalink.datasource.Datasource;
import com.datalink.datasource.DatasourceService;
import io.lettuce.core.ScanArgs;
import io.lettuce.core.ScanCursor;
import io.lettuce.core.api.sync.RedisCommands;
import io.lettuce.core.api.sync.RedisHashCommands;
import io.lettuce.core.api.sync.RedisKeyCommands;
import io.lettuce.core.api.sync.RedisListCommands;
import io.lettuce.core.api.sync.RedisServerCommands;
import io.lettuce.core.api.sync.RedisSetCommands;
import io.lettuce.core.api.sync.RedisSortedSetCommands;
import io.lettuce.core.api.sync.RedisStringCommands;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import org.springframework.web.bind.annotation.*;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/redis")
public class RedisController {
    private final RedisCommandService commandService;
    private final RedisConnectionManager redisManager;
    private final DatasourceService datasourceService;

    public RedisController(RedisCommandService commandService, RedisConnectionManager redisManager,
                           DatasourceService datasourceService) {
        this.commandService = commandService;
        this.redisManager = redisManager;
        this.datasourceService = datasourceService;
    }

    @PostMapping("/execute")
    public ApiResponse<RedisCommandService.Result> execute(@RequestBody ExecuteRequest req) {
        return ApiResponse.ok(commandService.execute(req.datasourceId, req.db, req.command));
    }

    @SuppressWarnings("unchecked")
    @GetMapping("/{datasourceId}/keys")
    public ApiResponse<Map<String, Object>> scanKeys(
            @PathVariable Long datasourceId,
            @RequestParam(defaultValue = "0") int db,
            @RequestParam(defaultValue = "*") String pattern,
            @RequestParam(defaultValue = "0") String cursor,
            @RequestParam(defaultValue = "100") long count) {
        Datasource ds = checkRedis(datasourceId);
        RedisHandle handle = redisManager.getOrCreate(ds);
        Object sync = handle.syncCommands();
        if (!handle.isCluster()) ((RedisCommands<String, String>) sync).select(db);
        var keyCmd    = (RedisKeyCommands<String, String>) sync;
        var serverCmd = (RedisServerCommands<String, String>) sync;
        var result = keyCmd.scan(ScanCursor.of(cursor), new ScanArgs().match(pattern).limit(count));
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("cursor", result.getCursor());
        body.put("finished", result.isFinished());
        body.put("keys", enrichKeys(sync, result.getKeys()));
        body.put("dbSize", serverCmd.dbsize());
        body.put("clusterMode", handle.isCluster());
        return ApiResponse.ok(body);
    }

    @SuppressWarnings("unchecked")
    @GetMapping("/{datasourceId}/key")
    public ApiResponse<Map<String, Object>> keyDetail(
            @PathVariable Long datasourceId,
            @RequestParam(defaultValue = "0") int db,
            @RequestParam @NotBlank String key) {
        Datasource ds = checkRedis(datasourceId);
        RedisHandle handle = redisManager.getOrCreate(ds);
        Object sync = handle.syncCommands();
        if (!handle.isCluster()) ((RedisCommands<String, String>) sync).select(db);

        var keyCmd  = (RedisKeyCommands<String, String>)       sync;
        var strCmd  = (RedisStringCommands<String, String>)    sync;
        var hashCmd = (RedisHashCommands<String, String>)      sync;
        var listCmd = (RedisListCommands<String, String>)      sync;
        var setCmd  = (RedisSetCommands<String, String>)       sync;
        var zsetCmd = (RedisSortedSetCommands<String, String>) sync;

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("key", key);
        String type = keyCmd.type(key);
        body.put("type", type);
        body.put("ttl", keyCmd.ttl(key));
        body.put("encoding", null);
        Object data;
        switch (type == null ? "none" : type) {
            case "string" -> {
                String v = strCmd.get(key);
                data = v;
                body.put("size", v == null ? 0 : v.length());
            }
            case "hash"   -> { data = hashCmd.hgetall(key);   body.put("size", hashCmd.hlen(key)); }
            case "list"   -> {
                long len = listCmd.llen(key);
                data = listCmd.lrange(key, 0, 199);
                body.put("size", len);
                body.put("truncated", len > 200);
            }
            case "set"    -> { data = setCmd.smembers(key);   body.put("size", setCmd.scard(key)); }
            case "zset"   -> {
                long len = zsetCmd.zcard(key);
                data = zsetCmd.zrangeWithScores(key, 0, 199);
                body.put("size", len);
                body.put("truncated", len > 200);
            }
            case "none"   -> { data = null; body.put("notFound", true); }
            default       -> data = null;
        }
        body.put("data", data);
        body.put("clusterMode", handle.isCluster());
        return ApiResponse.ok(body);
    }

    /**
     * 列出 db。standalone 用 INFO keyspace 一次拿到所有 db 的 key 数（避免循环 SELECT 污染共享连接）；
     * cluster 只有逻辑 0。
     */
    @SuppressWarnings("unchecked")
    @GetMapping("/{datasourceId}/dbs")
    public ApiResponse<Map<String, Object>> listDbs(@PathVariable Long datasourceId) {
        Datasource ds = checkRedis(datasourceId);
        RedisHandle handle = redisManager.getOrCreate(ds);
        Object sync = handle.syncCommands();
        var serverCmd = (RedisServerCommands<String, String>) sync;
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("clusterMode", handle.isCluster());
        List<Map<String, Object>> dbs = new ArrayList<>();
        if (handle.isCluster()) {
            Map<String, Object> d = new LinkedHashMap<>();
            d.put("db", 0);
            d.put("size", serverCmd.dbsize());
            dbs.add(d);
        } else {
            // INFO keyspace 返回:
            //   # Keyspace
            //   db0:keys=6,expires=0,avg_ttl=0
            //   db5:keys=2,expires=0,avg_ttl=0
            // 一次调用取到全部 db 的 key 数，不动连接 db 状态
            String info = serverCmd.info("keyspace");
            Map<Integer, Long> sizes = parseKeyspaceInfo(info);
            for (int i = 0; i < 16; i++) {
                Map<String, Object> d = new LinkedHashMap<>();
                d.put("db", i);
                d.put("size", sizes.getOrDefault(i, 0L));
                dbs.add(d);
            }
        }
        body.put("dbs", dbs);
        return ApiResponse.ok(body);
    }

    private static Map<Integer, Long> parseKeyspaceInfo(String info) {
        Map<Integer, Long> result = new LinkedHashMap<>();
        if (info == null) return result;
        for (String raw : info.split("\\r?\\n")) {
            String line = raw.trim();
            if (line.isEmpty() || !line.startsWith("db")) continue;
            int colon = line.indexOf(':');
            if (colon <= 2) continue;
            try {
                int db = Integer.parseInt(line.substring(2, colon));
                for (String prop : line.substring(colon + 1).split(",")) {
                    if (prop.startsWith("keys=")) {
                        result.put(db, Long.parseLong(prop.substring(5)));
                        break;
                    }
                }
            } catch (NumberFormatException ignore) {}
        }
        return result;
    }

    private Datasource checkRedis(Long datasourceId) {
        Datasource ds = datasourceService.getOrThrow(datasourceId);
        if (!"REDIS".equalsIgnoreCase(ds.getDbType())) {
            throw new BusinessException(400, "数据源不是 Redis 类型");
        }
        return ds;
    }

    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> enrichKeys(Object sync, List<String> keys) {
        var keyCmd = (RedisKeyCommands<String, String>) sync;
        List<Map<String, Object>> out = new ArrayList<>();
        for (String k : keys) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("name", k);
            m.put("type", keyCmd.type(k));
            m.put("ttl", keyCmd.ttl(k));
            out.add(m);
        }
        return out;
    }

    public static class ExecuteRequest {
        @NotNull public Long datasourceId;
        public Integer db;
        @NotBlank public String command;
    }
}
