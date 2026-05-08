# DataLink 部署文档

本文档覆盖**本地开发**、**生产部署**、**配置加固**、**升级回滚**四个场景。

---

## 📋 环境要求

| 组件 | 最低版本 | 推荐版本 |
|---|---|---|
| 操作系统 | macOS / Linux | Ubuntu 22.04 / macOS 14+ |
| JDK | 17 | Temurin 17 LTS |
| Maven | 3.9 | 3.9.x |
| Node.js | 18 | 20 LTS |
| Docker | 24 | OrbStack / Docker 26 |
| MySQL（元数据库） | 5.7 | 8.0 |
| 浏览器 | Chrome 100 / Edge 100 / Safari 15 / Firefox 100 | 最新版 |

---

## 🧪 本地开发

### 1. 启动依赖容器

```bash
docker compose up -d
```

会启动 4 个容器：

| 容器 | 端口 | 用途 |
|---|---|---|
| `datalink-meta-mysql` | 5306 | 平台元数据库 |
| `datalink-sample-mysql` | 5307 | 示例业务 MySQL（含 users/orders/products） |
| `datalink-sample-pg` | 5532 | 示例 PostgreSQL |
| `datalink-redis` | 5379 | 示例 Redis |

### 2. 启动后端

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home   # macOS Homebrew
# Linux 通常：export JAVA_HOME=/usr/lib/jvm/temurin-17-jdk-amd64

cd backend
mvn -DskipTests spring-boot:run
```

后端跑在 **http://localhost:8080**。Flyway 会自动跑 V1-V4 迁移并初始化 `admin/dba/dev` 三个内置账号。

### 3. 启动前端

```bash
cd frontend
npm install
npm run dev
```

前端跑在 **http://localhost:5173**。Vite 已配置 `/api` 代理到后端 8080。

### 4. 验证健康

```bash
curl http://localhost:8080/api/health
# → {"code":0,"data":{"status":"UP", "jvm":{...}, ...}}
```

---

## 🚀 生产部署

### 方式 A：Docker Compose（适合单机 / 小团队）

#### 1. 准备生产配置

```bash
# 复制模板
cp backend/src/main/resources/application.yml backend/src/main/resources/application-prod.yml
```

修改 `application-prod.yml` 中以下项（**必须**）：

```yaml
spring:
  profiles:
    active: prod
  datasource:
    url: jdbc:mysql://your-meta-mysql:3306/datalink?useSSL=true&...
    username: datalink
    password: ${DATALINK_META_PASSWORD}      # 走环境变量

datalink:
  jwt:
    secret: ${DATALINK_JWT_SECRET}           # 32 字节 base64，openssl rand -base64 32
  crypto:
    aes-key: ${DATALINK_AES_KEY}             # 32 字节 base64，同上
  query:
    timeout-seconds: 30
    per-user-concurrency: 5                  # 团队规模可适当上调
    global-concurrency: 100
```

#### 2. 打包

```bash
cd backend
mvn -DskipTests package
# 产出：backend/target/datalink-backend-1.0.0-SNAPSHOT.jar

cd ../frontend
npm run build
# 产出：frontend/dist/（静态文件，可走 nginx 或后端 static 目录）
```

#### 3. 启动

最简方式：
```bash
java -jar -Dspring.profiles.active=prod \
  -DDATALINK_JWT_SECRET="$(openssl rand -base64 32)" \
  -DDATALINK_AES_KEY="$(openssl rand -base64 32)" \
  -DDATALINK_META_PASSWORD='your-strong-password' \
  -Xmx2g -Xms2g \
  backend/target/datalink-backend-1.0.0-SNAPSHOT.jar
```

前端走 nginx：
```nginx
server {
  listen 80;
  server_name datalink.your-domain.com;
  root /var/www/datalink-frontend/dist;
  index index.html;

  location / {
    try_files $uri $uri/ /index.html;
  }

  location /api/ {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header Host $host;
  }
}
```

### 方式 B：Kubernetes（适合多副本 / 上线扩容）

> V1.0 暂未提供 K8s YAML，建议参考社区 Spring Boot 部署模板：
>
> - 后端 Deployment + readiness probe `/api/health`
> - 前端走 nginx-ingress 或独立 Service
> - 元数据 MySQL 走 RDS / 自建主从
> - **限流 / 审计队列 / 预检缓存当前是单实例 JVM 内存**，多副本部署需要先做 Redis 化（路线图待办）

---

## 🔐 配置加固清单（生产前必做）

### 必改项

| 配置 | 当前默认 | 行动 |
|---|---|---|
| `datalink.jwt.secret` | dev 固定值 | **换成 `openssl rand -base64 32`** |
| `datalink.crypto.aes-key` | dev 固定值 | **换成 `openssl rand -base64 32`** ⚠️ 改 key 会让已加密的数据源密码失效，需要重新录入 |
| 元数据库 root/datalink 密码 | docker-compose 中的 `root123` 等 | **换成强密码** |
| 内置账号密码 | `datalink123` | **登录后立即在「用户管理」里改 admin 密码**，建议禁用 dba/dev 内置账号或改密码 |
| 内置账号 dba/dev | 启用状态 | 不需要可禁用（用户管理 → 状态切换） |

### 强烈建议项

- [ ] 元数据库走 SSL（`useSSL=true&requireSSL=true`）
- [ ] 数据源连接走 SSL（前端勾「启用 SSL/TLS」）
- [ ] 给元数据库的 DataLink 账号最小权限（仅 `datalink` schema 的 SELECT/INSERT/UPDATE/DELETE）
- [ ] 给 t_audit_log 单独 INSERT-only 账号 + DENY UPDATE/DELETE 触发器（防审计被改）
- [ ] nginx 加 IP 白名单（如果只供内网）
- [ ] JVM 加 `-Xmx -Xms` 控制堆大小，加 `-XX:+HeapDumpOnOutOfMemoryError`

### 路线图项（V1.x 计划）

- [ ] AES key 走 KMS / Vault 取，不落本地配置
- [ ] 登录失败 5 次锁 30 分钟
- [ ] SSL 证书严格校验（上传 RDS CA）
- [ ] 数据脱敏（手机号 / 身份证）
- [ ] SQL 审批工作流

---

## 🗃️ 元数据库结构

| 表 | 用途 |
|---|---|
| `flyway_schema_history` | Flyway 版本表 |
| `t_user` | 平台用户（用户名 / BCrypt hash / 角色 / 状态 / 最近登录） |
| `t_datasource` | 数据源配置（密码 AES-256-GCM 加密 / SSL / cluster_mode） |
| `t_audit_log` | 审计日志（user/IP/数据源/SQL/状态/耗时/影响行数） |

迁移文件位于 `backend/src/main/resources/db/migration/V*.sql`，Flyway 自动跑：

- `V1__init.sql` — t_datasource + t_audit_log
- `V2__user_table.sql` — t_user
- `V3__datasource_ssl.sql` — ssl_enabled 字段
- `V4__datasource_cluster_mode.sql` — cluster_mode 字段

---

## 📊 监控与日志

### 应用日志

落盘位置：`backend/logs/`

| 文件 | 说明 |
|---|---|
| `datalink.log` | 当前主日志 |
| `datalink-error.log` | 仅 ERROR 级别 |
| `datalink-YYYY-MM-DD.0.log.gz` | 历史归档（按天 + 100MB 滚动，保留 14 天） |

可通过环境变量 `DATALINK_LOG_DIR` 改路径。

### 健康检查

`GET /api/health`（**无需登录**）返回：

```json
{
  "data": {
    "status": "UP",
    "uptime": "PT1H23M",
    "jvm": { "heapUsedMB": 240, "heapMaxMB": 8192, "threads": 35 },
    "concurrency": { "activeGlobal": 0, "globalLimit": 50, "activeUsers": 1 },
    "audit": { "queueSize": 0, "queueCapacity": 10000, "droppedTotal": 0 },
    "metaDb": { "status": "UP" }
  }
}
```

可直接接 Prometheus blackbox-exporter / K8s livenessProbe / readinessProbe。

---

## 🔄 升级 / 回滚

### 升级步骤

1. **备份元数据库**：
   ```bash
   docker exec datalink-meta-mysql mysqldump -uroot -p datalink > backup-$(date +%Y%m%d).sql
   ```
2. 拉取新版本，停后端，重新打包，启动
3. Flyway 会自动跑新增的迁移
4. 验证 `/api/health` + 关键流程（登录 / 执行 SQL / 审计落库）

### 回滚

- **代码回滚**：用旧 jar 启动即可
- **数据库回滚**：Flyway 不支持自动回滚，复杂迁移需要人工 SQL 还原。建议关键迁移前先拍 snapshot

---

## 📝 配置项完整列表

| 路径 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `server.port` | int | 8080 | 后端端口 |
| `datalink.jdbc.mysql-server-timezone` | string | Asia/Shanghai | MySQL serverTimezone |
| `datalink.jwt.secret` | base64 | (dev fixed) | JWT 签名密钥（32 字节） |
| `datalink.jwt.expiration-hours` | int | 8 | Token 有效期 |
| `datalink.crypto.aes-key` | base64 | (dev fixed) | 数据源密码 AES-256 加密密钥 |
| `datalink.query.default-max-rows` | int | 1000 | SQL 默认返回上限 |
| `datalink.query.hard-max-rows` | int | 100000 | SQL 强制行数上限 |
| `datalink.query.max-result-bytes` | long | 33554432 | 结果集字节上限（32MB） |
| `datalink.query.timeout-seconds` | int | 30 | 单条 SQL 超时 |
| `datalink.query.per-user-concurrency` | int | 3 | 每用户并发上限 |
| `datalink.query.global-concurrency` | int | 50 | 平台总并发上限 |
| `datalink.preview.overall-timeout-seconds` | int | 5 | 预检整体超时 |
| `datalink.preview.count-timeout-seconds` | int | 2 | 预检 COUNT 子超时 |
| `datalink.preview.count-row-threshold` | long | 5000 | EXPLAIN 估算 ≤ 阈值才跑 COUNT |
| `datalink.preview.concurrent-per-datasource` | int | 3 | 每数据源预检并发 |
| `datalink.preview.cache-ttl-seconds` | int | 30 | 预检缓存 TTL |
| `datalink.audit.async-queue-capacity` | int | 10000 | 审计队列容量 |
| `datalink.audit.async-batch-size` | int | 100 | 审计批量入库大小 |
| `datalink.audit.retention-days` | int | 90 | 审计保留天数 |
| `datalink.audit.cleanup-cron` | cron | 0 0 4 * * * | 清理任务 cron |

---

## 🆘 常见问题

### Q: 后端启动报 "datalink.crypto.aes-key 必须是 32 字节"

A: 配置的 base64 值解码后不是 32 字节。用 `openssl rand -base64 32` 生成。

### Q: 改了 AES key 后所有数据源测试连接都失败

A: 旧密码用旧 key 加密，换 key 后无法解密。需要：
1. 改回旧 key 或用旧 key 解密所有密码
2. 或直接登录平台重新「编辑数据源」录入密码（自动用新 key 加密）

### Q: 预检显示「优化器估算」很不准

A: PostgreSQL 优化器估算依赖 `ANALYZE` 后的统计信息。新表或长时间没 ANALYZE 的表估算会偏差大（默认 reltuples）。生产场景可以忽略，因为实际业务表都跑过 autovacuum。

### Q: 审计页选时间范围搜索没返回？

A: V1.0.1 已修复 `OffsetDateTime` 解析。如果仍出问题检查时间格式是否标准 ISO 8601。

### Q: 多个用户同时跑 SQL 平台变慢

A: 看 `/api/health` 的 `concurrency.activeGlobal`。默认 50 并发上限。如果到上限，新请求会等待 500ms 后返回 429。可调高 `datalink.query.global-concurrency`（注意 JVM 堆内存配套上调）。

---

## 📞 反馈

发现 Bug 或部署问题，欢迎到 [Issues](https://github.com/your-username/DataLink/issues) 提。
