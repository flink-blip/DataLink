-- DataLink platform metadata schema (V1.0 MVP)

CREATE TABLE IF NOT EXISTS t_datasource (
    id                  BIGINT AUTO_INCREMENT PRIMARY KEY,
    name                VARCHAR(64)  NOT NULL,
    db_type             VARCHAR(16)  NOT NULL COMMENT 'MYSQL / POSTGRESQL / REDIS',
    host                VARCHAR(128) NOT NULL,
    port                INT          NOT NULL,
    username            VARCHAR(64)  NOT NULL,
    password_encrypted  VARCHAR(512) NOT NULL,
    default_db          VARCHAR(64),
    permission_level    VARCHAR(16)  NOT NULL DEFAULT 'READ' COMMENT 'READ / WRITE / DDL',
    env_group           VARCHAR(32)  DEFAULT 'dev' COMMENT 'dev / test / prod',
    remark              VARCHAR(255),
    created_by          VARCHAR(64),
    created_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted             TINYINT      NOT NULL DEFAULT 0,
    UNIQUE KEY uk_name (name, deleted)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='datasource configurations';

CREATE TABLE IF NOT EXISTS t_audit_log (
    id                  BIGINT AUTO_INCREMENT PRIMARY KEY,
    username            VARCHAR(64)  NOT NULL,
    client_ip           VARCHAR(64),
    datasource_id       BIGINT,
    datasource_name     VARCHAR(64),
    action_type         VARCHAR(16)  NOT NULL COMMENT 'QUERY / EXECUTE / LOGIN / CONNECT_TEST / EXPORT',
    sql_text            TEXT,
    affected_rows       INT,
    execution_time_ms   INT,
    status              VARCHAR(16)  NOT NULL COMMENT 'SUCCESS / FAILED / TIMEOUT / BLOCKED',
    error_message       VARCHAR(1024),
    created_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_username    (username),
    KEY idx_datasource  (datasource_id),
    KEY idx_created_at  (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='audit log of all SQL operations';
