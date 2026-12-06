-- NEXUS · 移除标签功能（数据一并清理）
DROP TABLE IF EXISTS post_tags;
ALTER TABLE posts DROP COLUMN tags;
