-- PostgreSQL 示例库 shop（与 MySQL sample 同语义，方便对比联调）
-- 注：postgres 默认会建好 shop 数据库，这里直接在该库下建表

CREATE TABLE IF NOT EXISTS users (
    id           BIGSERIAL PRIMARY KEY,
    username     VARCHAR(64) NOT NULL UNIQUE,
    email        VARCHAR(128),
    phone        VARCHAR(20),
    status       SMALLINT DEFAULT 1,
    created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
COMMENT ON COLUMN users.status IS '1=active 0=disabled';

CREATE TABLE IF NOT EXISTS products (
    id           BIGSERIAL PRIMARY KEY,
    name         VARCHAR(128) NOT NULL,
    price        NUMERIC(10,2) NOT NULL,
    stock        INTEGER DEFAULT 0,
    category     VARCHAR(64),
    created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);

CREATE TABLE IF NOT EXISTS orders (
    id           BIGSERIAL PRIMARY KEY,
    user_id      BIGINT NOT NULL,
    total_amount NUMERIC(12,2) NOT NULL,
    status       VARCHAR(16) DEFAULT 'PENDING',
    created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

INSERT INTO users (username, email, phone) VALUES
  ('alice', 'alice@example.com', '13800138001'),
  ('bob',   'bob@example.com',   '13800138002'),
  ('carol', 'carol@example.com', '13800138003'),
  ('dave',  'dave@example.com',  '13800138004'),
  ('eve',   'eve@example.com',   '13800138005')
ON CONFLICT (username) DO NOTHING;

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
