-- DataLink platform users (V2 - persist users beyond JVM restart)

CREATE TABLE IF NOT EXISTS t_user (
    id              BIGINT       AUTO_INCREMENT PRIMARY KEY,
    username        VARCHAR(64)  NOT NULL,
    password_hash   VARCHAR(128) NOT NULL,
    role            VARCHAR(32)  NOT NULL COMMENT 'ADMIN / DBA / DEV / ANALYST / OPS / AUDITOR',
    email           VARCHAR(128),
    status          VARCHAR(16)  NOT NULL DEFAULT 'ACTIVE' COMMENT 'ACTIVE / DISABLED',
    last_login_at   DATETIME,
    created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uk_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='platform users';
