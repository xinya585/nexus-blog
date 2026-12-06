-- NEXUS · 分类体系
CREATE TABLE IF NOT EXISTS categories (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

ALTER TABLE posts ADD COLUMN category_id INTEGER;

CREATE INDEX IF NOT EXISTS idx_posts_category ON posts(category_id);
