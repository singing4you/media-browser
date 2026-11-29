import Database from 'better-sqlite3'
import config from '../config.js'

const db = new Database(config.dbPath)
db.pragma('journal_mode = WAL')

// =============================================================================
// 基础查询 helpers（变长参数），供各领域模块使用
// =============================================================================

export const queryAll = (sql, ...params) => db.prepare(sql).all(...params)
export const queryOne = (sql, ...params) => db.prepare(sql).get(...params)
export const queryRun = (sql, ...params) => db.prepare(sql).run(...params)

// 多步写操作包进事务：要么全部生效，要么全部回滚
export function runTransaction(fn) {
  db.transaction(fn)()
}

// =============================================================================
// Schema
// =============================================================================

db.exec(`
  CREATE TABLE IF NOT EXISTS video_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    path TEXT UNIQUE NOT NULL,
    size INTEGER DEFAULT 0,
    tags TEXT NOT NULL DEFAULT '[]',
    thumbnail_path TEXT,
    preview_frames TEXT,
    duration REAL DEFAULT 0,
    width INTEGER DEFAULT 0,
    height INTEGER DEFAULT 0,
    last_position REAL DEFAULT 0,
    watched_at INTEGER DEFAULT 0,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    favorited_at INTEGER DEFAULT 0,
    created_at INTEGER DEFAULT (strftime('%s', 'now')),
    updated_at INTEGER DEFAULT (strftime('%s', 'now'))
  );

  CREATE TABLE IF NOT EXISTS image_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    dir_path TEXT NOT NULL,
    path TEXT UNIQUE NOT NULL,
    size INTEGER DEFAULT 0,
    thumbnail_path TEXT,
    width INTEGER DEFAULT 0,
    height INTEGER DEFAULT 0,
    created_at INTEGER DEFAULT (strftime('%s', 'now')),
    updated_at INTEGER DEFAULT (strftime('%s', 'now'))
  );
  CREATE INDEX IF NOT EXISTS idx_image_dir ON image_files(dir_path);

  CREATE TABLE IF NOT EXISTS image_folders (
    dir_path TEXT PRIMARY KEY,
    tags TEXT NOT NULL DEFAULT '[]',
    is_favorite INTEGER NOT NULL DEFAULT 0,
    favorited_at INTEGER DEFAULT 0,
    updated_at INTEGER DEFAULT (strftime('%s', 'now'))
  );
`)

// =============================================================================
// 表名常量（与上面 schema 一一对应）
// =============================================================================

// 表名是拼进 SQL 的、无法参数化，所以 helpers 入口会做白名单校验，TABLES 之外的值直接抛错
// 兼容旧库：新加的进度字段不存在时自动补上（不会删除/修改已有数据）
function ensureVideoProgressColumns() {
  const columns = db.prepare("PRAGMA table_info(video_files)").all().map(r => r.name)
  if (!columns.includes('last_position')) {
    db.exec(`ALTER TABLE video_files ADD COLUMN last_position REAL DEFAULT 0`)
  }
  if (!columns.includes('watched_at')) {
    db.exec(`ALTER TABLE video_files ADD COLUMN watched_at INTEGER DEFAULT 0`)
  }
}
ensureVideoProgressColumns()

export const TABLES = Object.freeze({
  VIDEO_FILES: 'video_files',
  IMAGE_FILES: 'image_files',
  IMAGE_FOLDERS: 'image_folders',
})

// 收藏字段兼容旧库：新库由 CREATE TABLE 建好，旧库启动时补列（不删/不改已有数据）
function ensureFavoriteColumns() {
  for (const table of [TABLES.VIDEO_FILES, TABLES.IMAGE_FOLDERS]) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all().map(r => r.name)
    if (!columns.includes('is_favorite')) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0`)
    }
    if (!columns.includes('favorited_at')) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN favorited_at INTEGER DEFAULT 0`)
    }
  }
}
ensureFavoriteColumns()
