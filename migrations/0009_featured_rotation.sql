-- 首页推荐位：主编位 + 轮换位 + 到期时间
ALTER TABLE posts ADD COLUMN featured_role TEXT NOT NULL DEFAULT 'rotate';
ALTER TABLE posts ADD COLUMN featured_until TEXT;
