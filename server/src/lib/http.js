// =============================================================================
// HTTP 层工具：asyncHandler 包装器、响应构造
// =============================================================================

import { hasThumbnail } from './media.js';

// Express 惯用的 asyncHandler：统一捕获异步路由异常，返回 { success: false, error }
// （better-sqlite3 打开数据库是同步的，无需在此等待 DB 就绪）
export function asyncHandler(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  };
}

// 下发给前端的媒体 URL 统一在此构造：接口路径调整只需改这两处
export function streamUrl(filePath) {
  return `/api/stream?path=${encodeURIComponent(filePath)}`;
}

export function coverUrl(filePath) {
  return `/api/thumbnail?path=${encodeURIComponent(filePath)}`;
}

// DB 记录 → 前端视频项（jav 为 JAV 元数据缓存；未识别/未抓取时相关字段为空）
export function buildVideoItem(f) {
  const jav = f.jav || null;
  return {
    name: f.name,
    path: f.path,
    url: streamUrl(f.path),
    size: f.size,
    mtime: (f.updated_at || f.created_at) * 1000,
    duration: f.duration || 0,
    width: f.width || 0,
    height: f.height || 0,
    thumbnail: coverUrl(f.path),
    // 封面缓存是否已生成：前端据此决定先不渲染图片（显示标题占位），等补扫生成后再显示
    hasThumbnail: hasThumbnail(f.path),
    tags: f.tags || [],
    isFavorite: !!f.is_favorite,
    favoritedAt: f.favorited_at || 0,
    // JAV 元数据：番号从文件名识别，其余来自抓取缓存
    javCode: f.jav_code || '',
    javTitle: jav?.title || '',
    javActors: jav?.actors || [],
    javStudio: jav?.studio || '',
    javSeries: jav?.series || '',
    javCoverUrl: jav?.coverUrl || '',
    javReleaseUnix: jav?.releaseUnix || 0,
    javStatus: jav?.status || '',
  };
}

// DB 记录 → 前端图片项
export function buildImageItem(f) {
  return {
    name: f.name,
    path: f.path,
    url: streamUrl(f.path),
    size: f.size,
    mtime: (f.updated_at || f.created_at) * 1000,
    width: f.width || 0,
    height: f.height || 0,
    thumbnail: coverUrl(f.path),
  };
}

// DB 记录 → 视频元数据响应（/api/video-metadata/batch）
// thumbnail 为 null 表示封面尚未生成成功（前端保持占位，下次刷新重试）
export function buildMetadataItem(row) {
  return {
    duration: row.duration || 0,
    width: row.width || 0,
    height: row.height || 0,
    thumbnail: hasThumbnail(row.path) ? coverUrl(row.path) : null,
  };
}
