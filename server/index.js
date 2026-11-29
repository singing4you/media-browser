// =============================================================================
// 启动入口：从 server 目录直接启动后端服务
// =============================================================================

import { execSync } from 'child_process';
import config from './src/config.js';
import app from './src/app.js';
import { syncWithDatabase } from './src/lib/scanner.js';
import { startJavService } from './src/lib/jav.js';

// 启动前清理端口占用
try {
  const output = execSync(`netstat -ano | findstr :${config.port}`, { shell: 'cmd.exe', encoding: 'utf8' });
  for (const line of output.split('\n').filter(l => l.includes('LISTENING'))) {
    const pid = parseInt(line.trim().split(/\s+/).pop());   //pop最后一个元素，肯定是pid
    if (pid && pid > 0) {
      try { process.kill(pid); console.log(`[Server] 端口 ${config.port} 被 PID ${pid} 占用，已清理`); } catch { /* already gone */ }
    }
  }
} catch { /* no process on this port */ }

app.listen(config.port, '0.0.0.0', async () => {
  console.log(`[Server] 运行于 http://0.0.0.0:${config.port}`);
  // 启动后自动同步：文件扫描（元数据提取与封面生成在扫描后后台执行，各自打日志）
  try {
    console.log('[AutoSync] Starting filesystem sync...');
    const result = await syncWithDatabase();
    console.log(`[AutoSync] Done: ${result.added} added, ${result.removed} removed, ${result.updated} updated, ${result.removedFolders} orphan folder meta removed, ${result.total} total`);
  } catch (err) {
    // 打印完整 Error（含堆栈），err.message 无法定位错误来源
    console.error('[AutoSync] Error:', err);
  }
  // JAV 元数据：识别番号 + 后台限速抓取（helper 不存在时只打日志，不影响媒体库）
  startJavService();
});

console.log('[Server] 服务已启动，按 Ctrl+C 停止');
