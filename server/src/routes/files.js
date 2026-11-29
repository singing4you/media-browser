// =============================================================================
// 文件与系统操作（打开资源管理器、删除文件/文件夹、系统默认打开、视频流播放、磁盘扫描）
// =============================================================================

import fs from 'fs';
import path from 'path';
import { exec, spawn } from 'child_process';
import normalizePath from 'normalize-path';
import * as db from '../db/index.js';
import config from '../config.js';
import { isPathAllowed, getCodecInfo, isBrowserPlayable, findCachedTranscode, transcodeCachePathFor, pruneStaleTranscodes } from '../lib/media.js';
import { getSettings } from '../lib/settings.js';
import { asyncHandler } from '../lib/http.js';
import * as scanner from '../lib/scanner.js';
import { enqueueUnscrapedVideos } from '../lib/jav.js';

// 正在落盘转码的源文件路径集合：同一文件并发请求时，只有第一个写缓存，其余只看不写
const transcodeInflight = new Set();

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

  // 视频编码探测：告知前端该文件浏览器能否直解（不能则走 /api/stream/transcode）
  app.get('/api/stream/info', async (req, res) => {
    const filePath = req.query.path;
    if (!filePath) return res.status(400).json({ error: 'Missing path parameter' });
    const decodedPath = decodeURIComponent(filePath);
    if (!isPathAllowed(decodedPath)) return res.status(403).json({ error: 'Access denied' });
    if (!fs.existsSync(decodedPath)) return res.status(404).json({ error: 'File not found' });

    const info = await getCodecInfo(decodedPath);
    const needsTranscode = !isBrowserPlayable(info);
    res.json({
      needsTranscode,
      duration: info ? info.duration : 0,
      codec: info ? info.videoCodec : null,
      // 已有落盘转码缓存：前端可提示「转码缓存」，重播 / seek 都直接命中磁盘
      transcodeCached: needsTranscode && !!findCachedTranscode(decodedPath),
    });
  });

  // ffmpeg 边转边播：浏览器不能直解的视频实时转码为 H.264(8-bit) + AAC 的 fragmented mp4。
  // 开启转码缓存后：t=0 的完整转码同时落盘（临时文件 + 原子改名）；命中缓存时
  // t=0 直接 sendFile 整个缓存文件（Range/206 内置），t>0 用 stream copy 切片（不重编码、近乎即时）
  app.get('/api/stream/transcode', (req, res) => {
    const filePath = req.query.path;
    if (!filePath) return res.status(400).json({ error: 'Missing path parameter' });
    const decodedPath = decodeURIComponent(filePath);
    if (!isPathAllowed(decodedPath)) return res.status(403).json({ error: 'Access denied' });
    if (!fs.existsSync(decodedPath)) return res.status(404).json({ error: 'File not found' });

    let t = Number(req.query.t);
    if (!Number.isFinite(t) || t < 0) t = 0;

    const cacheEnabled = getSettings().transcodeCacheEnabled;
    const cached = cacheEnabled ? findCachedTranscode(decodedPath) : null;

    // 命中缓存：整文件直发，浏览器自带 Range 缓冲，重播 / 拖动进度条无需再转码
    if (cached && t === 0) {
      return res.sendFile(cached, {
        maxAge: config.cacheMaxAge * 1000, // sendFile 的 maxAge 单位为毫秒
        acceptRanges: true,
      });
    }

    // -ss 在 -i 之前：快速定位（重编码模式下精度足够；缓存切片为 stream copy 定位到就近关键帧）
    const args = cached
      ? ['-ss', String(t), '-i', cached, '-c', 'copy']
      : ['-ss', String(t), '-i', decodedPath,
         '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
         '-c:a', 'aac', '-b:a', '128k'];
    const proc = spawn('ffmpeg', [
      ...args,
      '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
      '-f', 'mp4', 'pipe:1',
    ]);

    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Cache-Control', 'no-cache');
    proc.stdout.pipe(res);

    // 未命中且从头播放：边播边写临时文件（pipe 支持多目的地），转完且写盘完成后原子改名入缓存
    let tmpPath = null;
    let cachePath = null;
    let writing = false;
    let settled = false;   // 缓存写入只结算一次（rename 或 unlink）
    let exitCode = null;   // ffmpeg 退出码（proc 'close' 时才确定）
    let flushed = false;   // 临时文件写盘完成（写流 'finish'）
    let outStream = null;
    if (cacheEnabled && !cached && t === 0 && !transcodeInflight.has(decodedPath)) {
      transcodeInflight.add(decodedPath);
      writing = true;
      cachePath = transcodeCachePathFor(decodedPath, fs.statSync(decodedPath));
      tmpPath = cachePath + '.tmp';
      outStream = fs.createWriteStream(tmpPath);
      proc.stdout.pipe(outStream);
    }

    const finishCacheWrite = (ok) => {
      if (!writing || settled) return;
      settled = true;
      transcodeInflight.delete(decodedPath);
      if (ok) {
        try {
          fs.renameSync(tmpPath, cachePath); // 原子替换
          pruneStaleTranscodes(decodedPath, cachePath); // 清掉源文件旧版本的缓存
          console.log('[Transcode] Cached:', cachePath);
        } catch (err) {
          console.error('[Transcode] Cache rename error:', err);
        }
      } else {
        try { fs.unlinkSync(tmpPath); } catch { /* 临时文件可能未创建 */ }
      }
    };

    // 结算条件：写盘完成 + 退出码已知，两个事件顺序不保证，谁先到都等另一个
    const settleIfReady = () => {
      if (flushed && exitCode !== null) finishCacheWrite(exitCode === 0);
    };
    if (outStream) {
      outStream.on('finish', () => { flushed = true; settleIfReady(); });
      outStream.on('error', err => {
        console.error('[Transcode] Cache write error:', err);
        finishCacheWrite(false);
      });
    }

    // 客户端断开必须杀掉 ffmpeg，否则进程泄漏；未转完的部分缓存在 close 后按非 0 退出丢弃
    req.on('close', () => {
      if (proc.exitCode === null && proc.signalCode === null) {
        proc.kill();
      }
    });

    // stderr 收集起来，仅在非 0 退出时完整打印（进度行不逐行打日志）
    let stderr = '';
    proc.stderr.on('data', chunk => { stderr += chunk; });
    proc.on('error', err => {
      console.error('[Transcode] ffmpeg spawn error:', err);
      finishCacheWrite(false);
      if (!res.headersSent) res.status(500).json({ error: 'Failed to start ffmpeg' });
    });
    proc.on('close', code => {
      exitCode = code;
      settleIfReady();
      if (code !== 0 && code !== null) {
        console.error(`[Transcode] ffmpeg exited with code ${code}:`, stderr);
      }
    });
  });

  // 手动触发磁盘扫描：同步磁盘 → 数据库，返回本次增删改统计
  app.post('/api/scan', asyncHandler(async (req, res) => {
    const result = await scanner.syncWithDatabase();
    // 扫描后自动识别新视频的 JAV 番号并排队抓取（后台限速执行，不阻塞接口响应）
    try {
      enqueueUnscrapedVideos();
    } catch (error) {
      console.error('[JAV] 扫描后排队失败：', error);
    }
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
