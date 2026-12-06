-- 分类排序：sort 越小越靠前，同值时按 id
ALTER TABLE categories ADD COLUMN sort INTEGER NOT NULL DEFAULT 0;
UPDATE categories SET sort = id;
