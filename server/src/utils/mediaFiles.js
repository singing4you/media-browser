// =============================================================================
// 媒体文件与路径工具：扩展名判断、目录遍历、路径安全校验
// =============================================================================

import path from 'path';
import fg from 'fast-glob';
import config from '../config.js';

// 支持的媒体文件扩展名
export const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp'];
export const VIDEO_EXTS = ['.mp4', '.avi', '.mov', '.mkv', '.flv', '.wmv', '.webm', '.ts', '.mts'];

export function isMediaFile(file) {
  const ext = path.extname(file).toLowerCase();
  return IMAGE_EXTS.includes(ext) || VIDEO_EXTS.includes(ext);
}

// 校验请求路径是否落在 MEDIA_PATHS 中（防止目录遍历）
// 加 '/' 是为了防止出现'/var/www/videos_fake'.startsWith('/var/www/videos') 为true的情况
export function isPathAllowed(filePath) {
  const normalizedPath = path.normalize(filePath).replace(/\\/g, '/');
  return config.mediaPaths.some(root =>
    normalizedPath === root || normalizedPath.startsWith(root + '/')   
  );
}

// 异步遍历目录，返回所有媒体文件的 { name, path, stat }
// 跳过 . 开头的文件/目录和 $ 开头的系统目录（如 $Recycle.Bin）
export async function walkDirAsync(dir) {
  const entries = await fg('**/*', {
    cwd: dir,
    absolute: true,
    onlyFiles: true,
    suppressErrors: true,
    stats: true,
  });

  return entries
    .filter(entry => {
      if (!isMediaFile(entry.path)) return false;
      const rel = path.relative(dir, entry.path); // 计算相对于根目录的路径
      if (rel.split(/[\\/]/).some(seg => seg.startsWith('$'))) return false; // 路径中任一级以 $ 开头则跳过
      return true;
    })
    .map(entry => ({
      name: path.basename(entry.path),
      path: entry.path,
      stat: entry.stats,
    }));
}
