// =============================================================================
// 数据库连接层：better-sqlite3 连接、WAL、schema、一次性迁移、事务与基础查询
//
// 数据模型（3 张表）：
//   video_files   视频：扫描字段 + tags(JSON 层级标签数组)
//   image_files   图片：扫描字段 + dir_path（所属目录路径）
//   image_folders 图片目录元数据：tags（首次打标签时 lazy 创建）
//
// 标签是自由字符串，层级用 '-' 连接（如 "动作电影-成龙"），随记录直接存储。
// 匹配规则：tag 精确命中或以 "tag-" 为前缀（即命中其子级）。
// =============================================================================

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
    updated_at INTEGER DEFAULT (strftime('%s', 'now'))
  );
`)

// =============================================================================
// 一次性迁移：旧 schema（media_files + tags/path_tags/video_ratings）→ 新模型
// 旧表不存在则跳过；全程一个事务，失败回滚不动旧数据
// =============================================================================

function tableExists(name) {
  return !!queryOne("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?", name)
}

function migrateLegacySchema() {
  if (!tableExists('media_files')) return

  runTransaction(() => {
    // 聚合旧标签关联：路径 -> [标签名]（兼容 video_tags/path_tags 两种旧结构）
    const tagMap = new Map()
    const tagSources = []
    if (tableExists('path_tags') && tableExists('tags')) {
      tagSources.push('SELECT pt.path, t.name FROM path_tags pt JOIN tags t ON t.id = pt.tag_id')
    }
    if (tableExists('video_tags') && tableExists('tags')) {
      tagSources.push('SELECT vt.video_path AS path, t.name FROM video_tags vt JOIN tags t ON t.id = vt.tag_id')
    }
    for (const sql of tagSources) {
      for (const row of queryAll(sql)) {
        if (!tagMap.has(row.path)) tagMap.set(row.path, [])
        tagMap.get(row.path).push(row.name)
      }
    }

    const insertVideo = db.prepare(`
      INSERT INTO video_files (name, path, size, tags, thumbnail_path, preview_frames, duration, width, height, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const insertImage = db.prepare(`
      INSERT INTO image_files (name, dir_path, path, size, thumbnail_path, width, height, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)

    const videoPaths = new Set()
    for (const row of queryAll('SELECT * FROM media_files')) {
      if (row.category === 'video') {
        videoPaths.add(row.path)
        const tags = JSON.stringify([...new Set(tagMap.get(row.path) || [])])
        insertVideo.run(
          row.name, row.path, row.size, tags,
          row.thumbnail_path, row.preview_frames, row.duration, row.width, row.height,
          row.created_at, row.updated_at
        )
      } else {
        const normalized = row.path.replace(/\\/g, '/')
        const dirPath = normalized.includes('/') ? normalized.substring(0, normalized.lastIndexOf('/')) : ''
        insertImage.run(row.name, dirPath, row.path, row.size, row.thumbnail_path, row.width, row.height, row.created_at, row.updated_at)
      }
    }

    // 旧标签路径中不是视频的，按文件夹标签迁移
    const insertFolder = db.prepare('INSERT OR IGNORE INTO image_folders (dir_path, tags) VALUES (?, ?)')
    for (const [p, names] of tagMap) {
      if (!videoPaths.has(p)) insertFolder.run(p, JSON.stringify([...new Set(names)]))
    }

    db.exec(`
      DROP TABLE IF EXISTS media_files;
      DROP TABLE IF EXISTS tags;
      DROP TABLE IF EXISTS path_tags;
      DROP TABLE IF EXISTS video_tags;
      DROP TABLE IF EXISTS video_ratings;
    `)
  })
  console.log('[DB] 旧 schema 迁移完成：media_files -> video_files/image_files，标签已合并')
}
migrateLegacySchema()

// =============================================================================
// 一次性迁移：删除评分功能遗留的 rating 列（video_files / image_folders）
// 旧库的 rating 列已不再被任何代码使用，直接 DROP 保持 schema 干净
// =============================================================================
/**
 * 取表的所有列名（PRAGMA table_info）
 * @param {string} table 表名（仅内部调用，非用户输入，可直接拼接）
 * @returns {string[]}
 */
function tableColumns(table) {
  const cols = /** @type {Array<{name: string}>} */ (queryAll(`PRAGMA table_info(${table})`))
  return cols.map(c => c.name)
}

function dropRatingColumns() {
  const targets = [
    ['video_files', 'rating'],
    ['image_folders', 'rating'],
  ].filter(([table, col]) => tableExists(table) && tableColumns(table).includes(col))

  if (targets.length === 0) return

  runTransaction(() => {
    // SQLite 不允许 DROP 被索引引用的列，必须先删掉评分索引
    db.exec('DROP INDEX IF EXISTS idx_video_rating')
    for (const [table, col] of targets) {
      db.exec(`ALTER TABLE ${table} DROP COLUMN ${col}`)
    }
  })
  console.log(`[DB] 已删除评分列：${targets.map(([t, c]) => `${t}.${c}`).join(', ')}`)
}
dropRatingColumns()

// =============================================================================
// 各领域模块共用的内部工具
// =============================================================================

// tags 列是 JSON 字符串，读出时统一解析为数组
export function parseTags(row) {
  return row ? { ...row, tags: JSON.parse(row.tags || '[]') } : row
}

// 标签匹配条件：精确命中或以其为前缀的子级（"动作电影" 命中 "动作电影-成龙"）
export const TAG_MATCH = `EXISTS (SELECT 1 FROM json_each({col}) je WHERE je.value = ? OR je.value LIKE ? || '-%')`

export const RECYCLE_FILTER = ["path NOT LIKE '%$Recycle.Bin%'", "path NOT LIKE '%System Volume Information%'"]
