export interface Env {
  /** D1 database, see migrations/0001_init.sql */
  DB: D1Database;
  /** R2 bucket for images and videos */
  MEDIA: R2Bucket;
  /** Static assets from ./public */
  ASSETS: Fetcher;
  /** Optional absolute site origin, e.g. https://blog.example.com */
  SITE_URL?: string;
}

export interface PostRow {
  id: number;
  slug: string;
  title: string;
  summary: string;
  content: string;
  cover: string | null;
  status: 'draft' | 'published';
  featured: number;
  featured_role?: 'anchor' | 'rotate' | string;
  featured_until?: string | null;
  views: number;
  reading_time: number;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  category_id?: number | null;
}

export interface MediaRow {
  id: number;
  key: string;
  filename: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  created_at: string;
  storage?: string;
  external_id?: string | null;
  message_id?: number | null;
}

export interface UserRow {
  id: number;
  email: string;
  name: string;
  password: string;
  role: string;
  created_at: string;
}
