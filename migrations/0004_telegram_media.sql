-- 媒体存储后端：r2（默认）或 telegram
ALTER TABLE media ADD COLUMN storage TEXT NOT NULL DEFAULT 'r2';
ALTER TABLE media ADD COLUMN external_id TEXT;
ALTER TABLE media ADD COLUMN message_id INTEGER;

CREATE INDEX IF NOT EXISTS idx_media_storage ON media(storage);
