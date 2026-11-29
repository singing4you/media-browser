#!/usr/bin/env bash
# 转码缓存 + 设置 API 冒烟测试：隔离环境（临时 DB / 媒体目录 / 缓存目录 / 端口 3310），不碰真实数据
set -u
export PATH="$PATH:/c/Program Files (x86)/ffmpeg/bin"
ROOT=/c/iv-smoke
rm -rf "$ROOT"; mkdir -p "$ROOT/media" "$ROOT/db" "$ROOT/cache"

echo '== 生成 HEVC 测试视频（浏览器不可直解） =='
ffmpeg -hide_banner -loglevel error -f lavfi -i testsrc=duration=8:size=640x360:rate=25 \
  -f lavfi -i sine=frequency=440:duration=8 \
  -c:v libx265 -pix_fmt yuv420p -tag:v hvc1 -c:a aac -y "$ROOT/media/test-hevc.mp4" || {
    echo 'x265 不可用，改用 mpeg2video'
    ffmpeg -hide_banner -loglevel error -f lavfi -i testsrc=duration=8:size=640x360:rate=25 \
      -c:v mpeg2video -y "$ROOT/media/test-mpg.ts"
  }
ls -la "$ROOT/media"

PORT=3310 DB_PATH='C:\iv-smoke\db\media.db' TRANSCODE_CACHE_DIR='C:\iv-smoke\cache' \
  MEDIA_PATHS='C:\iv-smoke\media' node server/index.js > "$ROOT/server.log" 2>&1 &
SERVER_PID=$!
cleanup() { taskkill //PID $SERVER_PID //T //F >/dev/null 2>&1; sleep 1; rm -rf "$ROOT" 2>/dev/null || true; }
trap cleanup EXIT
for i in $(seq 1 30); do curl -s -o /dev/null http://localhost:3310/api/settings && break; sleep 1; done

B=http://localhost:3310
F=$(ls "$ROOT/media" | head -1)
VP="C:/iv-smoke/media/$F"
ENC=$(node -e "console.log(encodeURIComponent(process.argv[1]))" "$VP")
pass=0; fail=0
check() { # name expected actual
  if [ "$2" = "$3" ]; then echo "PASS  $1"; pass=$((pass+1)); else echo "FAIL  $1 (期望 $2, 实际 $3)"; fail=$((fail+1)); fi
}

echo '== 设置 API =='
check 'GET /api/settings 默认开启缓存' 'true' "$(curl -s $B/api/settings | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).transcodeCacheEnabled))")"
check 'PUT 非法相对目录被拒' '400' "$(curl -s -o /dev/null -w '%{http_code}' -X PUT $B/api/settings -H 'Content-Type: application/json' -d '{"transcodeCacheDir":"relative/dir"}')"
check 'PUT 合法绝对目录' '200' "$(curl -s -o /dev/null -w '%{http_code}' -X PUT $B/api/settings -H 'Content-Type: application/json' -d '{"transcodeCacheDir":"C:\\iv-smoke\\cache"}')"
check 'settings.json 已落盘' 'yes' "$([ -f "$ROOT/db/settings.json" ] && echo yes || echo no)"

echo '== 编码探测 =='
check 'stream/info 需要转码' 'true' "$(curl -s "$B/api/stream/info?path=$ENC" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).needsTranscode))")"
check 'stream/info 初始无缓存' 'false' "$(curl -s "$B/api/stream/info?path=$ENC" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).transcodeCached))")"

echo '== 首次转码（边播边落盘） =='
BYTES=$(curl -s "$B/api/stream/transcode?path=$ENC&t=0" -o "$ROOT/first.mp4" -w '%{size_download}')
echo "  首次转码下载 $BYTES 字节"
sleep 1
check '缓存目录出现 mp4' '1' "$(ls "$ROOT/cache"/*.mp4 2>/dev/null | wc -l)"
check '无残留 .tmp' '0' "$(ls "$ROOT/cache"/*.tmp 2>/dev/null | wc -l)"
check 'stream/info 命中缓存' 'true' "$(curl -s "$B/api/stream/info?path=$ENC" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).transcodeCached))")"

echo '== 命中缓存：t=0 直发（Range 支持） =='
CODE=$(curl -s -o /dev/null -w '%{http_code}' -H 'Range: bytes=0-1023' "$B/api/stream/transcode?path=$ENC&t=0")
check 'Range 请求返回 206' '206' "$CODE"

echo '== 命中缓存：t=3 stream copy 切片 =='
CODE=$(curl -s -o "$ROOT/seek.mp4" -w '%{http_code}' "$B/api/stream/transcode?path=$ENC&t=3")
check 'seek 切片 200' '200' "$CODE"
check '切片非空' 'yes' "$([ -s "$ROOT/seek.mp4" ] && echo yes || echo no)"

echo '== 客户端中途断开：临时文件被清理 =='
curl -s --max-time 1 "$B/api/stream/transcode?path=$ENC&t=0" -o /dev/null 2>/dev/null
sleep 2
check '断开后无 .tmp / 无重复写入' '1' "$(ls "$ROOT/cache" 2>/dev/null | wc -l)"

echo '== 清理缓存 API =='
OUT=$(curl -s -X POST $B/api/transcode-cache/clear)
check 'clear 返回 removedCount=1' '1' "$(echo "$OUT" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).removedCount))")"
check '清理后缓存目录为空' '0' "$(ls "$ROOT/cache"/*.mp4 2>/dev/null | wc -l)"

echo
echo "结果：$pass 通过, $fail 失败"
[ $fail -eq 0 ]
