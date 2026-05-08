-- 示例业务库 shop：模拟一个电商订单场景，用于联调时执行 SQL

USE shop;

CREATE TABLE IF NOT EXISTS users (
    id           BIGINT AUTO_INCREMENT PRIMARY KEY,
    username     VARCHAR(64) NOT NULL,
    email        VARCHAR(128),
    phone        VARCHAR(20),
    status       TINYINT DEFAULT 1 COMMENT '1=active 0=disabled',
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS products (
    id           BIGINT AUTO_INCREMENT PRIMARY KEY,
    name         VARCHAR(128) NOT NULL,
    price        DECIMAL(10,2) NOT NULL,
    stock        INT DEFAULT 0,
    category     VARCHAR(64),
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    KEY idx_category (category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS orders (
    id           BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id      BIGINT NOT NULL,
    total_amount DECIMAL(12,2) NOT NULL,
    status       VARCHAR(16) DEFAULT 'PENDING',
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    KEY idx_user_id (user_id),
    KEY idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO users (username, email, phone) VALUES
  ('alice', 'alice@example.com', '13800138001'),
  ('bob',   'bob@example.com',   '13800138002'),
  ('carol', 'carol@example.com', '13800138003'),
  ('dave',  'dave@example.com',  '13800138004'),
  ('eve',   'eve@example.com',   '13800138005');

INSERT INTO products (name, price, stock, category) VALUES
  ('Mechanical Keyboard',  599.00, 120, 'electronics'),
  ('Ergonomic Chair',     1299.00,  30, 'furniture'),
  ('Coffee Beans 1kg',      89.00, 500, 'grocery'),
  ('Standing Desk',       2199.00,  15, 'furniture'),
  ('USB-C Hub',            199.00, 200, 'electronics');

INSERT INTO orders (user_id, total_amount, status) VALUES
  (1, 599.00,  'PAID'),
  (1, 89.00,   'PAID'),
  (2, 1299.00, 'PENDING'),
  (3, 2199.00, 'PAID'),
  (4, 199.00,  'CANCELLED'),
  (5, 688.00,  'PAID');
