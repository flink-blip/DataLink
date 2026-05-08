-- V4: 数据源新增「集群模式」标记，主要用于 Redis Cluster（AWS ElastiCache CME / Codis / 自建集群）
ALTER TABLE t_datasource
    ADD COLUMN cluster_mode TINYINT NOT NULL DEFAULT 0 COMMENT '是否为集群模式连接（Redis Cluster 等）' AFTER ssl_enabled;
