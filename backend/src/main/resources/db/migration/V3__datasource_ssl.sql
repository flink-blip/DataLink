-- V3: 数据源新增 SSL 开关，云数据库（特别是 AWS RDS）默认要求 SSL

ALTER TABLE t_datasource
    ADD COLUMN ssl_enabled TINYINT NOT NULL DEFAULT 0 COMMENT '是否启用 SSL/TLS 连接' AFTER permission_level;
