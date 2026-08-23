import { useRef, useState, useEffect, useCallback } from 'react';
import { 
  Play, Pause, Volume2, VolumeX, Maximize, Minimize,
  SkipBack, SkipForward, Loader2, AlertCircle, RotateCw, ExternalLink
} from 'lucide-react';
import { API_BASE } from '../config';
import { openFile } from '../api';

interface VideoPlayerProps {
  src: string;
  poster?: string | null;
  onEnded?: () => void;
  videoPath?: string;
}

export default function VideoPlayer({ src, poster, onEnded, videoPath }: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const volumeRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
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

  const formatTime = (seconds: number) => {
    if (!isFinite(seconds) || isNaN(seconds)) return '0:00';
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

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
    v.currentTime = Math.max(0, Math.min(duration || 0, time));
  }, [duration]);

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
    if (!containerRef.current) return;
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      containerRef.current.requestFullscreen();
    }
  }, []);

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
      switch (e.key) {
        case ' ':
        case 'k':
          e.preventDefault()
          togglePlay()
          break
        case 'ArrowLeft':
          e.preventDefault()
          seek(v.currentTime - 5)
          break
        case 'ArrowRight':
          e.preventDefault()
          seek(v.currentTime + 5)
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
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [togglePlay, seek, changeVolume, toggleMute, toggleFullscreen, volume])

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;

    const onProgress = () => {
      if (v.buffered.length > 0) {
        setBuffered(v.buffered.end(v.buffered.length - 1));
      }
    };
    const onTimeUpdate = () => {
      if (!isDragging) setCurrentTime(v.currentTime);
    };
    const onLoadedMetadata = () => {
      setDuration(v.duration);
      setIsLoading(false);
    };
    const onCanPlay = () => setIsLoading(false);
    const onWaiting = () => setIsLoading(true);
    const onPlaying = () => { setIsLoading(false); setIsPlaying(true); };
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onEnded = () => { setIsPlaying(false); onEnded?.(); };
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

    v.addEventListener('progress', onProgress);
    v.addEventListener('timeupdate', onTimeUpdate);
    v.addEventListener('loadedmetadata', onLoadedMetadata);
    v.addEventListener('canplay', onCanPlay);
    v.addEventListener('waiting', onWaiting);
    v.addEventListener('playing', onPlaying);
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    v.addEventListener('ended', onEnded);
    v.addEventListener('stalled', onStalled);
    v.addEventListener('error', onError);

    return () => {
      v.removeEventListener('progress', onProgress);
      v.removeEventListener('timeupdate', onTimeUpdate);
      v.removeEventListener('loadedmetadata', onLoadedMetadata);
      v.removeEventListener('canplay', onCanPlay);
      v.removeEventListener('waiting', onWaiting);
      v.removeEventListener('playing', onPlaying);
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
      v.removeEventListener('ended', onEnded);
      v.removeEventListener('stalled', onStalled);
      v.removeEventListener('error', onError);
    };
  }, [onEnded, isDragging]);

  useEffect(() => {
    setError(null);
    setIsLoading(true);
    setCurrentTime(0);
    setDuration(0);
    setBuffered(0);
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
      className="relative w-full aspect-video bg-black rounded-2xl overflow-hidden group focus:outline-none"
      tabIndex={0}
      onDoubleClick={toggleFullscreen}
    >
      <video
        ref={videoRef}
        src={src}
        poster={poster ?? undefined}
        className="w-full h-full object-contain cursor-pointer"
        preload="metadata"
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

      {isLoading && !error && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/40 pointer-events-none z-10">
          <Loader2 className="w-10 h-10 text-white/70 animate-spin" />
        </div>
      )}

      {!isPlaying && !isLoading && !error && (
        <div className="absolute inset-0 flex items-center justify-center z-10 pointer-events-none">
          <button 
            className="w-16 h-16 rounded-full bg-black/50 backdrop-blur-sm hover:bg-black/70 flex items-center justify-center shadow-lg transition-all hover:scale-110 border border-white/10 pointer-events-auto"
            onClick={togglePlay}
          >
            <Play className="w-7 h-7 text-white ml-1" fill="white" />
          </button>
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
                  {formatTime(hoverPreview.time)}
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
            {formatTime(currentTime)} / {formatTime(duration)}
          </span>

          <div className="flex items-center gap-1 ml-auto">
            <button onClick={toggleFullscreen} className="w-9 h-9 flex items-center justify-center rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-all">
              {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
