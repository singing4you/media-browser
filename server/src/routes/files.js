// =============================================================================
// 文件与系统操作（打开资源管理器、删除文件/文件夹、系统默认打开、视频流播放、磁盘扫描）
// =============================================================================

import fs from 'fs';
import path from 'path';
import { exec } from 'child_process';
import normalizePath from 'normalize-path';
import * as db from '../db/index.js';
import config from '../config.js';
import { isPathAllowed } from '../lib/media.js';
import { asyncHandler } from '../lib/http.js';
import * as scanner from '../lib/scanner.js';

export default function (app) {
  // 在 Windows 资源管理器中定位文件 / 打开文件夹
  app.post('/api/open-explorer', (req, res) => {
    const { folderPath, fileName } = req.body;
    try {
      const normalizedFolderPath = path.win32.normalize(folderPath);
      const fullFilePath = path.join(normalizedFolderPath, fileName);
      if (fileName && fs.existsSync(fullFilePath)) {
        exec(`cmd /c start /wait explorer /select,"${fullFilePath}"`, { encoding: 'utf8' }, (error) => {
          if (error) {
            exec(`cmd /c start "" "${normalizedFolderPath}"`, { encoding: 'utf8' }, (err2) => {
              if (err2) res.status(500).json({ error: 'Failed to open explorer' });
              else res.json({ success: true, message: 'Opened folder' });
            });
          } else {
            res.json({ success: true, message: 'Opened and selected file' });
          }
        });
      } else {
        exec(`cmd /c start "" "${normalizedFolderPath}"`, { encoding: 'utf8' }, (error) => {
          if (error) res.status(500).json({ error: 'Failed to open folder' });
          else res.json({ success: true, message: 'Opened folder' });
        });
      }
    } catch (error) {
      res.status(500).json({ error: 'Operation failed' });
    }
  });

  // 删除文件夹（磁盘 + 数据库记录）
  app.post('/api/delete-folder', async (req, res) => {
    const { folderPath } = req.body;
    try {
      const normalizedPath = path.win32.normalize(folderPath);
      console.log('[DeleteFolder] Attempting to delete:', normalizedPath);
      if (!fs.existsSync(normalizedPath)) {
        return res.status(404).json({ error: 'Folder not found' });
      }
      fs.rmSync(normalizedPath, { recursive: true, force: true });
      console.log('[DeleteFolder] Deleted from disk:', normalizedPath);
      const dbPath = normalizePath(folderPath, true);
      db.deleteImagesByDirPrefix(dbPath);
      db.deleteFolderMeta(dbPath);
      console.log('[DeleteFolder] Deleted from DB:', dbPath);
      res.json({ success: true, message: 'Folder deleted' });
    } catch (error) {
      console.error('[DeleteFolder] Error:', error);
      res.status(500).json({ error: 'Delete failed: ' + error.message });
    }
  });

  // 删除单个媒体文件（磁盘 + 数据库记录）
  app.post('/api/delete-media', async (req, res) => {
    const { filePath } = req.body;
    try {
      const normalizedPath = path.win32.normalize(filePath);
      console.log('[DeleteMedia] Attempting to delete:', normalizedPath);
      if (!fs.existsSync(normalizedPath)) {
        return res.status(404).json({ error: 'File not found' });
      }
      fs.unlinkSync(normalizedPath);
      console.log('[DeleteMedia] Deleted from disk:', normalizedPath);
      const dbPath = normalizePath(filePath);
      db.deleteVideo(dbPath);
      db.deleteImage(dbPath);
      console.log('[DeleteMedia] Deleted from DB:', dbPath);
      res.json({ success: true, message: 'File deleted' });
    } catch (error) {
      console.error('[DeleteMedia] Error:', error);
      res.status(500).json({ error: 'Delete failed: ' + error.message });
    }
  });

  // 使用系统默认程序打开文件
  app.post('/api/open-file', (req, res) => {
    const { filePath } = req.body;
    try {
      const normalizedPath = path.win32.normalize(filePath);
      if (!fs.existsSync(normalizedPath)) return res.status(404).json({ error: 'File not found' });
      exec(`cmd /c start "" "${normalizedPath}"`, { encoding: 'utf8' }, (error) => {
        if (error) res.status(500).json({ error: 'Failed to open file: ' + error.message });
        else res.json({ success: true, message: 'File opened' });
      });
    } catch (error) {
      res.status(500).json({ error: 'Operation failed: ' + error.message });
    }
  });

  // 视频流式播放（支持 Range/206）：res.sendFile（底层为 send 库）内置处理 Range/206/416/Content-Type/Accept-Ranges/HEAD
  app.get('/api/stream', (req, res) => {
    const filePath = req.query.path;
    if (!filePath) return res.status(400).json({ error: 'Missing path parameter' });
    const decodedPath = decodeURIComponent(filePath);
    if (!isPathAllowed(decodedPath)) return res.status(403).json({ error: 'Access denied' });
    if (!fs.existsSync(decodedPath)) return res.status(404).json({ error: 'File not found' });

    res.sendFile(decodedPath, {
      maxAge: config.cacheMaxAge * 1000, // sendFile 的 maxAge 单位为毫秒
      acceptRanges: true,
    });
  });

  // 手动触发磁盘扫描：同步磁盘 → 数据库，返回本次增删改统计
  app.post('/api/scan', asyncHandler(async (req, res) => {
    const result = await scanner.syncWithDatabase();
    res.json({
      success: true,
      added: result.added,
      removed: result.removed,
      updated: result.updated,
      removedFolders: result.removedFolders,
      total: result.total,
    });
  }));
}
