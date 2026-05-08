package com.datalink.redis;

import com.datalink.audit.AuditLogService;
import com.datalink.common.AuthContext;
import com.datalink.common.BusinessException;
import com.datalink.common.ConcurrencyGuard;
import com.datalink.datasource.Datasource;
import com.datalink.datasource.DatasourceService;
import io.lettuce.core.KeyValue;
import io.lettuce.core.ScanArgs;
import io.lettuce.core.ScanCursor;
import io.lettuce.core.api.sync.BaseRedisCommands;
import io.lettuce.core.api.sync.RedisCommands;
import io.lettuce.core.api.sync.RedisHashCommands;
import io.lettuce.core.api.sync.RedisKeyCommands;
import io.lettuce.core.api.sync.RedisListCommands;
import io.lettuce.core.api.sync.RedisServerCommands;
import io.lettuce.core.api.sync.RedisSetCommands;
import io.lettuce.core.api.sync.RedisSortedSetCommands;
import io.lettuce.core.api.sync.RedisStringCommands;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.Arrays;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Redis 命令执行 + 危险命令检测 + 审计。Standalone & Cluster 共用一份 dispatch 逻辑。
 * <p>
 * 实现要点：
 *  - sync 对象用 Object 持有（standalone = RedisCommands，cluster = RedisAdvancedClusterCommands）
 *  - dispatch 内部 cast 到细粒度接口（两边都实现了 RedisStringCommands / RedisHashCommands / ...）
 *  - SELECT 在 cluster 模式下不允许（cluster 只有逻辑 db 0）
 */
@Service
public class RedisCommandService {
    private static final Logger log = LoggerFactory.getLogger(RedisCommandService.class);

    private static final Set<String> BLOCKED = Set.of(
            "FLUSHALL", "FLUSHDB",
            "SHUTDOWN",
            "DEBUG",
            "SAVE",
            "SCRIPT",
            "MIGRATE",
            "REPLICAOF", "SLAVEOF"
    );

    private static final Set<String> WRITE_COMMANDS = Set.of(
            "SET", "SETEX", "SETNX", "PSETEX", "MSET", "MSETNX", "GETSET", "APPEND",
            "DEL", "UNLINK", "RENAME", "RENAMENX", "EXPIRE", "EXPIREAT", "PEXPIRE", "PERSIST",
            "INCR", "DECR", "INCRBY", "DECRBY", "INCRBYFLOAT",
            "HSET", "HMSET", "HSETNX", "HDEL", "HINCRBY", "HINCRBYFLOAT",
            "LPUSH", "RPUSH", "LPOP", "RPOP", "LREM", "LSET", "LTRIM", "RPOPLPUSH",
            "SADD", "SREM", "SPOP", "SDIFFSTORE", "SINTERSTORE", "SUNIONSTORE",
            "ZADD", "ZREM", "ZINCRBY", "ZREMRANGEBYRANK", "ZREMRANGEBYSCORE",
            "CONFIG"
    );

    private final DatasourceService datasourceService;
    private final RedisConnectionManager redisManager;
    private final AuditLogService auditLogService;
    private final ConcurrencyGuard guard;

    public RedisCommandService(DatasourceService datasourceService,
                               RedisConnectionManager redisManager,
                               AuditLogService auditLogService,
                               ConcurrencyGuard guard) {
        this.datasourceService = datasourceService;
        this.redisManager = redisManager;
        this.auditLogService = auditLogService;
        this.guard = guard;
    }

    public Result execute(Long datasourceId, Integer db, String rawCommand) {
        Datasource ds = datasourceService.getOrThrow(datasourceId);
        if (!"REDIS".equalsIgnoreCase(ds.getDbType())) {
            throw new BusinessException("数据源不是 Redis 类型");
        }
        long start = System.currentTimeMillis();
        AuthContext.CurrentUser cu = AuthContext.get();
        String username = cu == null ? "anonymous" : cu.username();

        List<String> tokens = RedisCommandParser.tokenize(rawCommand);
        String cmd = tokens.get(0).toUpperCase(Locale.ROOT);
        String[] args = tokens.subList(1, tokens.size()).toArray(new String[0]);

        if (BLOCKED.contains(cmd)) {
            return blocked(ds, rawCommand, "危险命令禁止执行：" + cmd, cmd, start);
        }
        if ("KEYS".equals(cmd) && args.length > 0 && "*".equals(args[0])) {
            return blocked(ds, rawCommand,
                    "禁止 KEYS *（会一次性扫描全库 key 阻塞 Redis），请用 SCAN 命令或 KEYS 加更具体的 pattern",
                    cmd, start);
        }
        String level = ds.getPermissionLevel() == null ? "READ" : ds.getPermissionLevel().toUpperCase();
        if ("READ".equals(level) && WRITE_COMMANDS.contains(cmd)) {
            return blocked(ds, rawCommand,
                    "数据源权限为只读，禁止执行写命令 " + cmd, cmd, start);
        }

        RedisHandle handle = redisManager.getOrCreate(ds);
        if ("SELECT".equals(cmd) && handle.isCluster()) {
            return blocked(ds, rawCommand,
                    "Redis 集群模式不支持 SELECT（只有逻辑 db 0）", cmd, start);
        }

        try (var permit = guard.acquire(username, "redis")) {
            // standalone 才需要切 db；cluster 只有 db 0
            if (db != null && !handle.isCluster()) {
                ((RedisCommands<String, String>) handle.syncCommands()).select(db);
            }
            Object data;
            try {
                data = dispatch(handle, cmd, args);
            } catch (UnsupportedCommandException uce) {
                int elapsed = (int) (System.currentTimeMillis() - start);
                auditLogService.logSqlExecution(ds.getId(), ds.getName(), rawCommand, null,
                        elapsed, "FAILED", uce.getMessage());
                return new Result(false, "ERROR", null, uce.getMessage(), elapsed, cmd, false);
            } catch (Exception e) {
                int elapsed = (int) (System.currentTimeMillis() - start);
                String msg = e.getMessage() == null ? e.toString() : e.getMessage();
                auditLogService.logSqlExecution(ds.getId(), ds.getName(), rawCommand, null,
                        elapsed, "FAILED", msg);
                return new Result(false, "ERROR", null, msg, elapsed, cmd, false);
            }
            int elapsed = (int) (System.currentTimeMillis() - start);
            auditLogService.logSqlExecution(ds.getId(), ds.getName(), rawCommand,
                    countAffected(data), elapsed, "SUCCESS", null);
            return new Result(true, classify(data), data, null, elapsed, cmd, false);
        } catch (BusinessException be) {
            int elapsed = (int) (System.currentTimeMillis() - start);
            auditLogService.logSqlExecution(ds.getId(), ds.getName(), rawCommand, null, elapsed,
                    be.getCode() == 429 ? "RATE_LIMITED" : "FAILED", be.getMessage());
            return new Result(false, "ERROR", null, be.getMessage(), elapsed, cmd, false);
        }
    }

    private Result blocked(Datasource ds, String raw, String reason, String cmd, long start) {
        auditLogService.logSqlExecution(ds.getId(), ds.getName(), raw, null,
                (int) (System.currentTimeMillis() - start), "BLOCKED", reason);
        return new Result(false, "ERROR", null, reason,
                (int) (System.currentTimeMillis() - start), cmd, true);
    }

    /**
     * 命令分发 —— 按命令类别 cast 到细粒度接口，standalone / cluster 同时适用。
     * 每条命令实现都在 dispatch 内 inline，未在白名单的命令会 throw UnsupportedCommandException。
     */
    @SuppressWarnings("unchecked")
    private Object dispatch(RedisHandle handle, String cmd, String[] args) {
        Object sync = handle.syncCommands();
        var str    = (RedisStringCommands<String, String>)    sync;
        var hash   = (RedisHashCommands<String, String>)      sync;
        var list   = (RedisListCommands<String, String>)      sync;
        var set    = (RedisSetCommands<String, String>)       sync;
        var zset   = (RedisSortedSetCommands<String, String>) sync;
        var key    = (RedisKeyCommands<String, String>)       sync;
        var server = (RedisServerCommands<String, String>)    sync;
        @SuppressWarnings("unused")
        var base   = (BaseRedisCommands<String, String>)      sync;

        return switch (cmd) {
            // ===== 通用 =====
            case "PING"     -> base.ping();
            case "SELECT"   -> {
                // SELECT 只在 standalone 有意义；cluster 路径已在前面拦截
                ((RedisCommands<String, String>) sync).select(Integer.parseInt(args[0]));
                yield "OK";
            }
            case "DBSIZE"   -> server.dbsize();
            case "INFO"     -> args.length == 0 ? server.info() : server.info(args[0]);
            case "TIME"     -> server.time();
            case "CLIENT"   -> {
                if (args.length == 0)
                    throw new UnsupportedCommandException("CLIENT 需要子命令，目前支持 LIST / ID");
                String sub = args[0].toUpperCase();
                if ("LIST".equals(sub)) yield server.clientList();
                if ("ID".equals(sub))   yield server.clientId();
                throw new UnsupportedCommandException("CLIENT " + sub + " 暂不支持，目前支持 LIST / ID");
            }

            // ===== Key 管理 =====
            case "EXISTS"    -> key.exists(args);
            case "TYPE"      -> key.type(args[0]);
            case "TTL"       -> key.ttl(args[0]);
            case "PTTL"      -> key.pttl(args[0]);
            case "EXPIRE"    -> key.expire(args[0], Long.parseLong(args[1]));
            case "EXPIREAT"  -> key.expireat(args[0], Long.parseLong(args[1]));
            case "PEXPIRE"   -> key.pexpire(args[0], Long.parseLong(args[1]));
            case "PERSIST"   -> key.persist(args[0]);
            case "DEL"       -> key.del(args);
            case "UNLINK"    -> key.unlink(args);
            case "RENAME"    -> key.rename(args[0], args[1]);
            case "RENAMENX"  -> key.renamenx(args[0], args[1]);
            case "RANDOMKEY" -> key.randomkey();
            case "KEYS"      -> key.keys(args[0]);
            case "SCAN"      -> {
                ScanCursor cursor = ScanCursor.of(args[0]);
                ScanArgs scanArgs = new ScanArgs();
                for (int i = 1; i < args.length - 1; i += 2) {
                    String k = args[i].toUpperCase();
                    if ("MATCH".equals(k)) scanArgs.match(args[i + 1]);
                    else if ("COUNT".equals(k)) scanArgs.limit(Long.parseLong(args[i + 1]));
                }
                var r = key.scan(cursor, scanArgs);
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("cursor", r.getCursor());
                m.put("keys", r.getKeys());
                m.put("finished", r.isFinished());
                yield m;
            }

            // ===== String =====
            case "GET"     -> str.get(args[0]);
            case "SET"     -> {
                if (args.length == 2) yield str.set(args[0], args[1]);
                throw new UnsupportedCommandException(
                        "SET 暂只支持 SET key value 两参形式（EX/PX/NX/XX 选项需要在 V1.x 加上）");
            }
            case "SETEX"   -> str.setex(args[0], Long.parseLong(args[1]), args[2]);
            case "SETNX"   -> str.setnx(args[0], args[1]);
            case "GETSET"  -> str.getset(args[0], args[1]);
            case "MGET"    -> str.mget(args);
            case "MSET"    -> {
                Map<String, String> m = new LinkedHashMap<>();
                for (int i = 0; i < args.length - 1; i += 2) m.put(args[i], args[i + 1]);
                yield str.mset(m);
            }
            case "STRLEN"  -> str.strlen(args[0]);
            case "APPEND"  -> str.append(args[0], args[1]);
            case "INCR"    -> str.incr(args[0]);
            case "DECR"    -> str.decr(args[0]);
            case "INCRBY"  -> str.incrby(args[0], Long.parseLong(args[1]));
            case "DECRBY"  -> str.decrby(args[0], Long.parseLong(args[1]));

            // ===== Hash =====
            case "HSET"     -> hash.hset(args[0], args[1], args[2]);
            case "HGET"     -> hash.hget(args[0], args[1]);
            case "HMGET"    -> hash.hmget(args[0], Arrays.copyOfRange(args, 1, args.length));
            case "HGETALL"  -> hash.hgetall(args[0]);
            case "HKEYS"    -> hash.hkeys(args[0]);
            case "HVALS"    -> hash.hvals(args[0]);
            case "HLEN"     -> hash.hlen(args[0]);
            case "HEXISTS"  -> hash.hexists(args[0], args[1]);
            case "HDEL"     -> hash.hdel(args[0], Arrays.copyOfRange(args, 1, args.length));
            case "HINCRBY"  -> hash.hincrby(args[0], args[1], Long.parseLong(args[2]));

            // ===== List =====
            case "LPUSH"    -> list.lpush(args[0], Arrays.copyOfRange(args, 1, args.length));
            case "RPUSH"    -> list.rpush(args[0], Arrays.copyOfRange(args, 1, args.length));
            case "LPOP"     -> list.lpop(args[0]);
            case "RPOP"     -> list.rpop(args[0]);
            case "LRANGE"   -> list.lrange(args[0], Long.parseLong(args[1]), Long.parseLong(args[2]));
            case "LLEN"     -> list.llen(args[0]);
            case "LINDEX"   -> list.lindex(args[0], Long.parseLong(args[1]));
            case "LREM"     -> list.lrem(args[0], Long.parseLong(args[1]), args[2]);

            // ===== Set =====
            case "SADD"     -> set.sadd(args[0], Arrays.copyOfRange(args, 1, args.length));
            case "SREM"     -> set.srem(args[0], Arrays.copyOfRange(args, 1, args.length));
            case "SMEMBERS" -> set.smembers(args[0]);
            case "SCARD"    -> set.scard(args[0]);
            case "SISMEMBER"-> set.sismember(args[0], args[1]);

            // ===== Sorted Set =====
            case "ZADD"     -> zset.zadd(args[0], Double.parseDouble(args[1]), args[2]);
            case "ZRANGE"   -> zset.zrange(args[0], Long.parseLong(args[1]), Long.parseLong(args[2]));
            case "ZRANGEBYSCORE" -> zset.zrangebyscore(args[0],
                    io.lettuce.core.Range.create(Double.parseDouble(args[1]), Double.parseDouble(args[2])));
            case "ZCARD"    -> zset.zcard(args[0]);
            case "ZSCORE"   -> zset.zscore(args[0], args[1]);
            case "ZREM"     -> zset.zrem(args[0], Arrays.copyOfRange(args, 1, args.length));

            default -> throw new UnsupportedCommandException("命令暂不支持：" + cmd
                    + "（V1 Redis 控制台支持 GET/SET/DEL/EXPIRE/HGET/HSET/HGETALL/LPUSH/RPUSH/LRANGE/SADD/SMEMBERS/ZADD/ZRANGE/SCAN/INFO/DBSIZE 等）");
        };
    }

    private String classify(Object data) {
        if (data == null) return "NULL";
        if (data instanceof Number) return "INTEGER";
        if (data instanceof Boolean) return "BOOLEAN";
        if (data instanceof Map) return "MAP";
        if (data instanceof KeyValue) return "MAP";
        if (data instanceof Collection) return "LIST";
        return "STRING";
    }

    private Integer countAffected(Object data) {
        if (data instanceof Number n) return n.intValue();
        return null;
    }

    public record Result(
            boolean success,
            String responseType,
            Object data,
            String error,
            int elapsedMs,
            String command,
            boolean blocked
    ) {}

    private static class UnsupportedCommandException extends RuntimeException {
        UnsupportedCommandException(String msg) { super(msg); }
    }
}
