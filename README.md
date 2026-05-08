# DataLink · 数据库管理平台

> 一个企业级的统一数据库访问、SQL 审核与审计平台。对标 Bytebase / Archery。
>
> 支持 MySQL / PostgreSQL / Redis（含集群模式 + SSL）三种数据源，提供 SQL 编辑、预检、危险操作拦截、审计追溯、用户与权限管理，开箱即用。

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Java](https://img.shields.io/badge/Java-17-blue.svg)](https://adoptium.net/)
[![Spring Boot](https://img.shields.io/badge/Spring%20Boot-3.2-green.svg)](https://spring.io/projects/spring-boot)
[![React](https://img.shields.io/badge/React-18-61dafb.svg)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6.svg)](https://www.typescriptlang.org/)

---

## ✨ 核心特性

- 🗄️ **多数据源支持** —— MySQL 5.7/8.0、PostgreSQL 12-16、Redis 5-7（含 Cluster 模式 + TLS/SSL）
- 🛡️ **SQL 智能检测** —— 基于 JSqlParser 的 5 条内置规则（全表 UPDATE/DELETE、DROP、TRUNCATE、SELECT *）+ 易扩展
- 🔍 **执行预检** —— 跑 SQL 前预估影响行数 + 耗时；EXPLAIN 优先，小表 COUNT 兜底，大表（≥10w）红色预警 + 分批指南
- 🚦 **平台级护栏** —— 每用户 3 路 / 全局 50 路并发限流；结果集 32MB 字节上限防 OOM；30s 单查询超时
- 🔐 **角色化权限** —— ADMIN / DBA / DEV / ANALYST / OPS / AUDITOR 六角色，菜单 + 接口双层校验
- 📊 **审计闭环** —— 异步队列写入 + 90 天 TTL 分批清理；按用户 / 数据源 / 时间 / 关键词全文检索
- 🎨 **现代化 UI** —— Linear 风设计；Monaco SQL 编辑器（多 Tab + 自动保存 + 历史回溯）；Redis 终端（redis-cli 风格暗色界面）；ECharts 数据图表
- 🚪 **redis-cli 命令终端** —— 安全的命令白名单 + 危险命令拦截（FLUSHALL / KEYS \* / DEBUG / SHUTDOWN）+ Key 浏览器（SCAN 分页）

## 🏗️ 技术栈

| 层 | 技术 |
|---|---|
| 后端 | Spring Boot 3.2 · Java 17 · Maven · JPA + Flyway |
| 数据库连接 | HikariCP（MySQL/PG）· Lettuce 6（Redis）· JSqlParser 4.9 |
| 前端 | React 18 · TypeScript 5 · Vite 8 · Ant Design 5 · Monaco Editor · ECharts |
| 元数据库 | MySQL 8.0 |
| 部署依赖 | Docker + Docker Compose |

## 📸 界面预览

> 截图占位：建议补充以下页面截图后替换
>
> - `docs/screenshots/dashboard.png` — Dashboard 概览
> - `docs/screenshots/sql-editor.png` — SQL 编辑器
> - `docs/screenshots/preview.png` — SQL 预检卡片
> - `docs/screenshots/redis-console.png` — Redis 控制台
> - `docs/screenshots/audit-logs.png` — 审计日志

## 🚀 快速开始（5 分钟）

### 前置条件

- macOS / Linux
- Docker + Docker Compose（[OrbStack](https://orbstack.dev/) 或 [Docker Desktop](https://www.docker.com/products/docker-desktop/) 都行）
- JDK 17（推荐 [Temurin](https://adoptium.net/) 或 `brew install openjdk@17`）
- Maven 3.9+（`brew install maven`）
- Node.js 18+ + npm

### 一键启动

```bash
# 1. 克隆仓库
git clone https://github.com/<your-username>/DataLink.git
cd DataLink

# 2. 启动依赖容器（元数据 MySQL + 示例 MySQL/PG/Redis）
docker compose up -d

# 3. 启动后端（端口 8080）
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home   # 按你的 JDK 路径
cd backend
mvn -DskipTests spring-boot:run

# 4. 启动前端（另开一个终端，端口 5173）
cd frontend
npm install
npm run dev
```

访问 **http://localhost:5173** 即可。

### 默认账号

| 用户名 | 密码 | 角色 |
|---|---|---|
| `admin` | `datalink123` | ADMIN（管理员） |
| `dba` | `datalink123` | DBA |
| `dev` | `datalink123` | DEV |

> ⚠️ **生产部署前必须改密码、换 JWT secret、换 AES key**。详见 [`DEPLOYMENT.md`](DEPLOYMENT.md)。

## 📁 目录结构

```
DataLink/
├── backend/                              # Spring Boot 3 后端
│   ├── pom.xml
│   └── src/main/
│       ├── java/com/datalink/
│       │   ├── auth/                     # 用户、角色、JWT
│       │   ├── audit/                    # 异步审计 + TTL 清理
│       │   ├── common/                   # 并发护栏 / 异常 / 上下文
│       │   ├── config/                   # CORS / Filter 注册
│       │   ├── crypto/                   # AES-GCM 加密
│       │   ├── dashboard/                # 概览统计
│       │   ├── datasource/               # 数据源 CRUD + 连接池管理
│       │   ├── health/                   # /api/health
│       │   ├── redis/                    # Lettuce 命令分发 + 危险拦截
│       │   └── sql/                      # SQL 检测 / 执行 / 预检
│       └── resources/
│           ├── application.yml
│           ├── application-dev.yml
│           ├── logback-spring.xml
│           └── db/migration/             # Flyway V1-V4
├── frontend/                             # Vite + React 18 前端
│   └── src/
│       ├── api/                          # axios + 类型定义
│       ├── components/                   # 通用组件（StatCard / ResultChart 等）
│       ├── pages/                        # Dashboard / SqlEditor / RedisConsole / ...
│       └── theme/                        # 设计 token / antd 主题 / 图表配置
├── sample-init/                          # 示例 MySQL 种子表
├── sample-pg-init/                       # 示例 PostgreSQL 种子表
├── docker-compose.yml                    # 元数据库 + 三个示例数据源容器
├── DEPLOYMENT.md                         # 部署 + 配置说明
├── LICENSE
└── README.md
```

## 🧪 已实现的 SQL 检测规则

| 编号 | 规则名 | 级别 | 触发条件 |
|---|---|---|---|
| R001 | no-where-update | 错误 | `UPDATE` 缺 `WHERE` |
| R002 | no-where-delete | 错误 | `DELETE` 缺 `WHERE` |
| R003 | drop-table | 错误 | 包含 `DROP TABLE` |
| R004 | truncate-table | 错误 | 包含 `TRUNCATE` |
| R005 | select-star | 警告 | `SELECT *` 未指定字段 |

> 规则系统易扩展：实现 `SqlRule` 接口 + `@Component` 即可被自动加载。

## 🛡️ 平台护栏一览

| 维度 | 配置 | 默认值 |
|---|---|---|
| 单 SQL 超时 | `datalink.query.timeout-seconds` | 30s |
| 结果集行数上限 | `datalink.query.hard-max-rows` | 100,000 |
| 结果集字节上限 | `datalink.query.max-result-bytes` | 32 MiB |
| 每用户并发 | `datalink.query.per-user-concurrency` | 3 |
| 全局并发 | `datalink.query.global-concurrency` | 50 |
| 预检整体超时 | `datalink.preview.overall-timeout-seconds` | 5s |
| 预检 COUNT 阈值 | `datalink.preview.count-row-threshold` | 5,000 |
| 审计队列容量 | `datalink.audit.async-queue-capacity` | 10,000 |
| 审计保留天数 | `datalink.audit.retention-days` | 90 |

## 🛂 角色权限矩阵

| 操作 | ADMIN | DBA | AUDITOR | DEV / ANALYST / OPS |
|---|:---:|:---:|:---:|:---:|
| 列数据源 / 看 metadata | ✅ | ✅ | ✅ | ✅ |
| 创建 / 编辑 / 删除数据源 | ✅ | ✅ | ❌ | ❌ |
| 执行 SQL | ✅ | ✅ | — | ✅ |
| 自己的审计日志 | ✅ | ✅ | ✅ | ✅ |
| 全平台审计日志 | ✅ | — | ✅ | ❌ |
| Dashboard 概览 | ✅ | ✅ | ✅ | ❌ |
| 用户管理 | ✅ | ❌ | ❌ | ❌ |

## 🛣️ 路线图（V1.x 候选）

- [ ] SQL 审批工作流（PRD 3.6）
- [ ] 数据导出审批（>1w 行）
- [ ] 敏感字段自动脱敏（手机号 / 身份证）
- [ ] 慢查询大盘 + 索引建议
- [ ] SSH 隧道 + SSL 严格证书校验
- [ ] 表数据双击编辑
- [ ] 全局搜索（Cmd+K）
- [ ] 接入 ES 做审计归档
- [ ] MongoDB / ClickHouse / Oracle 支持
- [ ] Prometheus + 飞书告警

## 🤝 贡献

欢迎 PR / Issue。提 PR 前请确保：

```bash
# 后端编译过
cd backend && mvn -DskipTests compile

# 前端类型检查过
cd frontend && npx tsc --noEmit
```

## 📄 License

[MIT](LICENSE) © 2026 lori
