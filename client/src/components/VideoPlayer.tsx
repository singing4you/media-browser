import { useRef, useState, useEffect, useCallback } from 'react';
import { 
  Play, Pause, Volume2, VolumeX, Maximize, Minimize,
  SkipBack, SkipForward, Loader2, AlertCircle, RotateCw, ExternalLink
} from 'lucide-react';
import { API_BASE } from '../config';
import { openFile, getStreamInfo, type StreamInfo } from '../api';
import { formatDuration, getTranscodeUrl } from '../lib/media-utils';

interface VideoPlayerProps {
  src: string;
  poster?: string | null;
  onEnded?: () => void;
  videoPath?: string;
  // 挂载后自动播放（用于推荐流全屏播放层，由用户点击触发、浏览器允许有声自动播放）
  autoPlay?: boolean;
  // 禁用自带全屏按钮 / F 键 / 双击全屏（推荐流全屏播放层整体已是全屏，避免嵌套冲突）
  disableFullscreen?: boolean;
  // 撑满父容器（替代固定 16:9）：全屏播放层里竖屏视频按屏幕高度放最大，不再局限于 16:9 小盒
  fill?: boolean;
  // 起始播放秒数：从卡片悬停预览 / 主推播放器带进度的「接着播」
  startTime?: number;
  // 播放进度回调（绝对时间，秒；转码模式已含 ?t= 偏移）：用于全屏层关闭时回传进度
  onProgress?: (absTime: number) => void;
  // 浏览器不能直解的视频是否自动走实时转码；false（默认）时提示用系统默认播放器打开
  autoTranscode?: boolean;
}

export default function VideoPlayer({ src, poster, onEnded, videoPath, autoPlay = false, disableFullscreen = false, fill = false, startTime = 0, onProgress, autoTranscode = false }: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const volumeRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [currentTime, setCurrentTime] = useState(startTime);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [buffered, setBuffered] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  // 进度条悬浮预览：帧图 + 对应时间点
  const [hoverPreview, setHoverPreview] = useState<{ x: number; time: number } | null>(null);
  // 转码模式：浏览器不能直解的视频走 /api/stream/transcode（ffmpeg 边转边播）
  const [streamInfo, setStreamInfo] = useState<StreamInfo | null>(null);
  const [transcodeOffset, setTranscodeOffset] = useState(Math.floor(startTime)); // 当前转码流起始秒
  const [transcodeBlocked, setTranscodeBlocked] = useState(false); // 关闭自动转码时，对需要转码的视频进行拦截
  const resumePlayRef = useRef(false); // 转码 seek 重载前是否在播放（用于重载后续播）
  const startAppliedRef = useRef(false); // startTime 只应用一次（转码模式由 transcodeOffset 体现，不 seek）
  const userOverrideRef = useRef(false); // 用户本次播放手动选择「仍要转码」
  const transcodeMode = !!streamInfo?.needsTranscode && !transcodeBlocked;

  // 挂载 / 视频切换时探测编码；失败按可直解处理（api 层已回退 needsTranscode: false）
  // 首次挂载保留 startTime 对应的 transcodeOffset，只有 videoPath 变化才清零
  const prevVideoPathRef = useRef(videoPath);
  useEffect(() => {
    setStreamInfo(null);
    setTranscodeBlocked(false);
    userOverrideRef.current = false;
    if (prevVideoPathRef.current !== videoPath) {
      prevVideoPathRef.current = videoPath;
      setTranscodeOffset(0);
    }
    if (!videoPath) return;
    let cancelled = false;
    getStreamInfo(videoPath).then(info => { if (!cancelled) setStreamInfo(info); });
    return () => { cancelled = true; };
  }, [videoPath]);

  // 关闭自动转码且当前视频需要转码时，弹出 fallback 让用户选择系统播放器或手动转码
  useEffect(() => {
    if (!streamInfo) return
    if (streamInfo.needsTranscode && !autoTranscode && !userOverrideRef.current) {
      setTranscodeBlocked(true)
    } else {
      setTranscodeBlocked(false)
    }
  }, [streamInfo, autoTranscode])

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v || error) return;
    if (v.paused) {
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  }, [error]);

  const toggleMute = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setIsMuted(v.muted);
  }, []);

  const seek = useCallback((time: number) => {
    const v = videoRef.current;
    if (!v) return;
    const clamped = Math.max(0, Math.min(duration || 0, time));
    if (transcodeMode) {
      // 转码模式：换一个起始秒的转码流（src 变化触发自动重载），记录播放状态以便续播
      resumePlayRef.current = !v.paused && !v.ended;
      setCurrentTime(clamped);
      setTranscodeOffset(clamped);
    } else {
      v.currentTime = clamped;
    }
  }, [duration, transcodeMode]);

  const changeVolume = useCallback((vol: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = vol;
    setVolume(vol);
    if (vol > 0 && v.muted) {
      v.muted = false;
      setIsMuted(false);
    }
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (disableFullscreen || !containerRef.current) return;
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      containerRef.current.requestFullscreen();
    }
  }, [disableFullscreen]);

  const retry = useCallback(() => {
    setError(null);
    setErrorDetails(null);
    setIsLoading(true);
    const v = videoRef.current;
    if (v) {
      v.load();
    }
  }, []);

  const openExternalPlayer = useCallback(() => {
    if (videoPath) openFile(videoPath);
  }, [videoPath]);

  const resetHideTimer = useCallback(() => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    setShowControls(true);
    if (isPlaying) {
      hideTimerRef.current = setTimeout(() => setShowControls(false), 3000);
    }
  }, [isPlaying]);

  useEffect(() => {
    const handler = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const onMove = () => resetHideTimer();
    const onLeave = () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      if (isPlaying) setShowControls(false);
    };

    container.addEventListener('mousemove', onMove);
    container.addEventListener('mouseleave', onLeave);
    return () => {
      container.removeEventListener('mousemove', onMove);
      container.removeEventListener('mouseleave', onLeave);
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, [isPlaying, resetHideTimer]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      // 如果焦点在输入框中，不拦截快捷键
      const tag = (document.activeElement?.tagName || '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return

      const v = videoRef.current
      if (!v) return
      // 转码模式下 v.currentTime 是相对转码流起点的，显示时间要加 offset
      const cur = transcodeMode ? transcodeOffset + v.currentTime : v.currentTime
      switch (e.key) {
        case ' ':
        case 'k':
          e.preventDefault()
          togglePlay()
          break
        case 'ArrowLeft':
          e.preventDefault()
          seek(cur - 5)
          break
        case 'ArrowRight':
          e.preventDefault()
          seek(cur + 5)
          break
        case 'ArrowUp':
          e.preventDefault()
          changeVolume(Math.min(1, volume + 0.1))
          break
        case 'ArrowDown':
          e.preventDefault()
          changeVolume(Math.max(0, volume - 0.1))
          break
        case 'm':
          toggleMute()
          break
        case 'f':
          toggleFullscreen()
          break
        case 'o':
          e.preventDefault()
          openExternalPlayer()
          break
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [togglePlay, seek, changeVolume, toggleMute, toggleFullscreen, volume, transcodeMode, transcodeOffset])

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;

    const onBufferProgress = () => {
      if (v.buffered.length > 0) {
        // 转码模式下 buffered 相对转码流起点，加 offset 换算成显示时间
        setBuffered((transcodeMode ? transcodeOffset : 0) + v.buffered.end(v.buffered.length - 1));
      }
    };
    const onTimeUpdate = () => {
      const abs = transcodeMode ? transcodeOffset + v.currentTime : v.currentTime;
      if (!isDragging) setCurrentTime(abs);
      onProgress?.(abs);
    };
    const onLoadedMetadata = () => {
      // 转码流是管道输出的 fmp4，v.duration 为 NaN/Infinity，用探测到的原始时长
      setDuration(transcodeMode && streamInfo ? streamInfo.duration : v.duration);
      // 直解模式应用起始进度（「接着播」）；转码模式由 transcodeOffset（?t=）体现，无需 seek
      if (!startAppliedRef.current) {
        startAppliedRef.current = true;
        if (startTime > 0 && !transcodeMode && isFinite(v.duration) && v.duration > 0) {
          v.currentTime = Math.min(startTime, v.duration);
        }
      }
      setIsLoading(false);
    };
    const onCanPlay = () => {
      setIsLoading(false);
      // 转码 seek 导致 src 重载后自动续播
      if (resumePlayRef.current) {
        resumePlayRef.current = false;
        v.play().catch(() => {});
      }
    };    const onWaiting = () => setIsLoading(true);
    const onPlaying = () => { setIsLoading(false); setIsPlaying(true); };
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    // 注意：不能把局部处理函数命名为 onEnded，否则会遮蔽同名 prop（onEnded?.() 变成自递归）
    const handleEnded = () => { setIsPlaying(false); onEnded?.(); };
    const onStalled = () => setIsLoading(true);
    const onError = () => {
      const err = v.error;
      let msg = '视频加载失败';
      let details = '';
      if (err) {
        switch (err.code) {
          case 1: msg = '视频加载被中止'; break;
          case 2: msg = '网络错误，无法加载视频'; break;
          case 3: msg = '视频解码失败，格式可能不支持'; break;
          case 4: msg = '视频格式不支持或文件损坏'; break;
        }
        details = `错误代码：${err.code}`;
      }
      setError(msg);
      setErrorDetails(details);
      setIsLoading(false);
    };

    v.addEventListener('progress', onBufferProgress);
    v.addEventListener('timeupdate', onTimeUpdate);
    v.addEventListener('loadedmetadata', onLoadedMetadata);
    v.addEventListener('canplay', onCanPlay);
    v.addEventListener('waiting', onWaiting);
    v.addEventListener('playing', onPlaying);
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    v.addEventListener('ended', handleEnded);
    v.addEventListener('stalled', onStalled);
    v.addEventListener('error', onError);

    return () => {
      v.removeEventListener('progress', onBufferProgress);
      v.removeEventListener('timeupdate', onTimeUpdate);
      v.removeEventListener('loadedmetadata', onLoadedMetadata);
      v.removeEventListener('canplay', onCanPlay);
      v.removeEventListener('waiting', onWaiting);
      v.removeEventListener('playing', onPlaying);
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
      v.removeEventListener('ended', handleEnded);
      v.removeEventListener('stalled', onStalled);
      v.removeEventListener('error', onError);
    };
  }, [onEnded, onProgress, isDragging, transcodeMode, transcodeOffset, streamInfo]);

  // src 变化时重置播放状态；首次挂载跳过，保留 startTime 带来的初始进度
  const prevSrcRef = useRef(src);
  useEffect(() => {
    if (prevSrcRef.current === src) return;
    prevSrcRef.current = src;
    setError(null);
    setIsLoading(true);
    setCurrentTime(0);
    setDuration(0);
    setBuffered(0);
    setTranscodeOffset(0);
  }, [src]);

  const handleProgressMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
    const bar = progressRef.current;
    if (!bar) return;

    const updateSeek = (clientX: number) => {
      const rect = bar.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const time = ratio * duration;
      setCurrentTime(time);
    };

    updateSeek(e.clientX);

    const onMouseMove = (ev: MouseEvent) => updateSeek(ev.clientX);
    const onMouseUp = (ev: MouseEvent) => {
      const rect = bar.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      seek(ratio * duration);
      setIsDragging(false);
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  }, [duration, seek]);

  const handleVolumeMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const bar = volumeRef.current;
    if (!bar) return;

    const updateVol = (clientX: number) => {
      const rect = bar.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      changeVolume(ratio);
    };

    updateVol(e.clientX);

    const onMouseMove = (ev: MouseEvent) => updateVol(ev.clientX);
    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  }, [changeVolume]);

  const progress = duration > 0 ? (currentTime / duration) * 100 : 0;
  const bufferedProgress = duration > 0 ? (buffered / duration) * 100 : 0;

  // 悬浮进度条：计算预览帧位置与时间点（t 取整，天然节流，浏览器/服务端双缓存）
  const handleProgressHover = useCallback((e: React.MouseEvent) => {
    const bar = progressRef.current;
    if (!bar || !duration) return;
    const rect = bar.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHoverPreview({ x: ratio * rect.width, time: ratio * duration });
  }, [duration]);

  return (
    <div 
      ref={containerRef}
      className={fill
        ? "relative w-full h-full bg-black overflow-hidden group focus:outline-none"
        : "relative w-full aspect-video bg-black rounded-2xl overflow-hidden group focus:outline-none"}
      tabIndex={0}
      onDoubleClick={disableFullscreen ? undefined : toggleFullscreen}
    >
      <video
        ref={videoRef}
        src={transcodeMode && videoPath ? getTranscodeUrl(videoPath, transcodeOffset) : src}
        poster={poster ?? undefined}
        className="w-full h-full object-contain cursor-pointer"
        preload="auto"
        autoPlay={autoPlay}
        playsInline
        onClick={togglePlay}
      />

      {error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/80 z-10">
          <AlertCircle className="w-12 h-12 text-red-400 mb-3" />
          <p className="text-white/80 text-sm mb-1">{error}</p>
          {errorDetails && (
            <p className="text-white/40 text-xs mb-2 max-w-md text-center px-4">{errorDetails}</p>
          )}
          <div className="flex gap-2 mt-3">
            <button
              onClick={retry}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white/80 text-sm transition-colors"
            >
              <RotateCw className="w-4 h-4" />
              重试
            </button>
            {videoPath && (
              <button
                onClick={openExternalPlayer}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600/80 hover:bg-blue-600 text-white text-sm transition-colors"
              >
                <ExternalLink className="w-4 h-4" />
                用默认播放器打开
              </button>
            )}
          </div>
        </div>
      )}

      {transcodeBlocked && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/85 z-20">
          <AlertCircle className="w-12 h-12 text-amber-400 mb-3" />
          <p className="text-white/80 text-sm mb-1">浏览器无法直接播放此格式</p>
          <p className="text-white/40 text-xs mb-4">自动转码已关闭</p>
          <div className="flex gap-2">
            {videoPath && (
              <button
                onClick={openExternalPlayer}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600/80 hover:bg-blue-600 text-white text-sm transition-colors"
              >
                <ExternalLink className="w-4 h-4" />
                用默认播放器打开
              </button>
            )}
            <button
              onClick={() => { userOverrideRef.current = true; setTranscodeBlocked(false); }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white/80 text-sm transition-colors"
            >
              <RotateCw className="w-4 h-4" />
              仍要转码播放
            </button>
          </div>
        </div>
      )}

      {isLoading && !error && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/40 pointer-events-none z-10">
          <Loader2 className="w-10 h-10 text-white/70 animate-spin" />
        </div>
      )}

      <div 
        className={`absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent pt-10 pb-3 px-3 transition-opacity duration-300 ${showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      >
        <div
          ref={progressRef}
          className="relative h-1 bg-white/10 rounded-full cursor-pointer mb-3 group/progress hover:h-2 transition-all"
          onMouseDown={handleProgressMouseDown}
          onMouseMove={handleProgressHover}
          onMouseLeave={() => setHoverPreview(null)}
        >
          {/* 悬浮预览：帧图 + 时间点 */}
          {hoverPreview && videoPath && duration > 0 && (
            <div
              className="absolute bottom-full mb-2 z-20 pointer-events-none -translate-x-1/2"
              style={{ left: `clamp(80px, ${hoverPreview.x}px, calc(100% - 80px))` }}
            >
              <div className="relative w-40 aspect-video rounded-lg overflow-hidden border border-white/20 bg-black shadow-xl">
                <img
                  src={`${API_BASE}/api/frame?path=${encodeURIComponent(videoPath)}&t=${Math.round(hoverPreview.time)}`}
                  alt=""
                  className="w-full h-full object-cover"
                  draggable={false}
                />
                <span className="absolute bottom-1 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-black/70 text-[10px] font-mono text-white/90 tabular-nums">
                  {formatDuration(hoverPreview.time)}
                </span>
              </div>
            </div>
          )}
          <div className="absolute h-full bg-white/20 rounded-full" style={{ width: `${bufferedProgress}%` }} />
          <div className="absolute h-full bg-purple-500 rounded-full" style={{ width: `${progress}%` }} />
          <div 
            className="absolute top-1/2 -translate-y-1/2 w-3 h-3 bg-white rounded-full shadow-md opacity-0 group-hover/progress:opacity-100 transition-opacity"
            style={{ left: `calc(${progress}% - 6px)` }}
          />
        </div>

        <div className="flex items-center gap-1">
          <button onClick={() => seek(currentTime - 10)} className="w-9 h-9 flex items-center justify-center rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-all">
            <SkipBack className="w-4 h-4" />
          </button>
          <button onClick={togglePlay} className="w-10 h-10 flex items-center justify-center rounded-xl bg-white/20 hover:bg-white/30 text-white transition-all">
            {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
          </button>
          <button onClick={() => seek(currentTime + 10)} className="w-9 h-9 flex items-center justify-center rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-all">
            <SkipForward className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-1 ml-2">
            <button onClick={toggleMute} className="w-8 h-8 flex items-center justify-center rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-all">
              {isMuted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <div 
              ref={volumeRef}
              className="w-16 h-1 bg-white/20 rounded-full cursor-pointer relative group/vol"
              onMouseDown={handleVolumeMouseDown}
            >
              <div className="absolute h-full bg-white/60 rounded-full" style={{ width: `${(isMuted ? 0 : volume) * 100}%` }} />
            </div>
          </div>

          <span className="text-[11px] text-white/60 font-mono ml-2 tabular-nums">
            {formatDuration(currentTime)} / {formatDuration(duration)}
          </span>
          {transcodeMode && (
            <span className={`text-[10px] ml-1 ${streamInfo?.transcodeCached ? 'text-emerald-400/80' : 'text-amber-400/80'}`}>
              {streamInfo?.transcodeCached
                ? '转码缓存'
                : `转码中${streamInfo?.codec ? ` (${streamInfo.codec})` : ''}`}
            </span>
          )}

          <div className="flex items-center gap-1 ml-auto">
            {videoPath && (
              <button
                onClick={openExternalPlayer}
                className="w-9 h-9 flex items-center justify-center rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-all"
                title="用默认播放器打开（O）"
              >
                <ExternalLink className="w-4 h-4" />
              </button>
            )}
            {!disableFullscreen && (
              <button onClick={toggleFullscreen} className="w-9 h-9 flex items-center justify-center rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-all">
                {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
