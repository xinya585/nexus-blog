-- NEXUS · 自定义菜单支持二级菜单
ALTER TABLE nav_links ADD COLUMN parent_id INTEGER;

CREATE INDEX IF NOT EXISTS idx_nav_links_parent ON nav_links(parent_id);
