// =============================================================================
// 启动入口：从 server 目录直接启动后端服务
// =============================================================================

import { execSync } from 'child_process';
import config from './src/config.js';
import app from './src/app.js';
import { syncWithDatabase } from './src/lib/scanner.js';
import { ensureJavBossStarted, stopJavBoss } from './src/lib/javboss.js';

// 兜底：本地服务不因为一次偶发的文件/网络错误整体退出（Windows 读盘偶发
// 「UNKNOWN: unknown error, read」、移动硬盘临时掉线等）。必须打印完整 Error（含堆栈），
// 否则下次还是没法定位；这两个事件只记日志、进程继续跑。
process.on('uncaughtException', (error) => {
  console.error('[Server] Uncaught exception（服务继续运行）：', error);
});
process.on('unhandledRejection', (reason) => {
  console.error('[Server] Unhandled rejection（服务继续运行）：', reason);
});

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
  // 内置 JavBoss 运行时：后台自动拉起（不阻塞媒体库同步；8655 已有实例则复用）
  ensureJavBossStarted().catch(err => console.error('[JavBoss] 自动启动失败：', err));
  // 启动后自动同步：文件扫描（元数据提取与封面生成在扫描后后台执行，各自打日志）
  try {
    console.log('[AutoSync] Starting filesystem sync...');
    const result = await syncWithDatabase();
    console.log(`[AutoSync] Done: ${result.added} added, ${result.removed} removed, ${result.updated} updated, ${result.removedFolders} orphan folder meta removed, ${result.total} total`);
  } catch (err) {
    // 打印完整 Error（含堆栈），err.message 无法定位错误来源
    console.error('[AutoSync] Error:', err);
  }
});

// 退出时关闭由本进程拉起的 JavBoss（外部启动的实例不动）
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    stopJavBoss();
    process.exit(0);
  });
}
process.on('exit', () => stopJavBoss());

console.log('[Server] 服务已启动，按 Ctrl+C 停止');
