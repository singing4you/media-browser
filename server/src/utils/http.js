// =============================================================================
// HTTP 层工具：asyncHandler 包装器、响应构造
// =============================================================================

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
  return `/api/thumbnail/cover?path=${encodeURIComponent(filePath)}`;
}

// DB 记录 → 前端视频项
export function buildVideoItem(f) {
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
    previewFrames: f.preview_frames || null,
    tags: f.tags || [],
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
export function buildMetadataItem(row) {
  return {
    duration: row.duration || 0,
    width: row.width || 0,
    height: row.height || 0,
    thumbnail: coverUrl(row.path),
    previewFrames: row.preview_frames || null,
  };
}
