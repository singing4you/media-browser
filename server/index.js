// =============================================================================
// 启动入口：从 server 目录直接启动后端服务
// =============================================================================

import { execSync } from 'child_process';
import config from './src/config.js';
import app from './src/app.js';
import { autoSyncFilesystem } from './src/services/scanner.js';

// 启动前清理端口占用
try {
  const output = execSync(`netstat -ano | findstr :${config.port}`, { shell: 'cmd.exe', encoding: 'utf8' });
  for (const line of output.split('\n').filter(l => l.includes('LISTENING'))) {
    const pid = parseInt(line.trim().split(/\s+/).pop());
    if (pid && pid > 0) {
      try { process.kill(pid); console.log(`[Server] 端口 ${config.port} 被 PID ${pid} 占用，已清理`); } catch { /* already gone */ }
    }
  }
} catch { /* no process on this port */ }

app.listen(config.port, '0.0.0.0', async () => {
  console.log(`[Server] 运行于 http://0.0.0.0:${config.port}`);
  await autoSyncFilesystem();
});

console.log('[Server] 服务已启动，按 Ctrl+C 停止');
