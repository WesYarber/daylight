import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  Video,
  VideoOff,
  X,
  LayoutGrid,
  Columns4,
  Pencil,
  Volume2,
  VolumeX,
  Mic,
  MicOff,
  Radio
} from 'lucide-react';
import type { CameraFeed } from '../types';
import { api } from '../api';
import {
  canUseMicrophone,
  openScryptedLive,
  type ScryptedLiveHandle
} from '../utils/scryptedWebrtc';
import {
  isScryptedLiveCamera,
  resolveCameraLiveWsUrl,
  resolveCameraStreamUrl
} from '../utils/cameraPopup';

interface CameraTileProps {
  cam: CameraFeed;
  paused: boolean;
  refreshTick: number;
  onOpenFullscreen: (cam: CameraFeed) => void;
  onEdit: (cam: CameraFeed, e: React.MouseEvent) => void;
}

/**
 * Flicker-free double-buffered snapshot camera tile.
 * Ring cameras refresh cloud snapshots periodically to save battery; clicking opens live WebRTC video.
 */
const CameraTile: React.FC<CameraTileProps> = ({
  cam,
  paused,
  refreshTick,
  onOpenFullscreen,
  onEdit
}) => {
  const [src, setSrc] = useState<string>('');
  const [status, setStatus] = useState<'loading' | 'live' | 'error'>('loading');
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const mountedRef = useRef(true);

  const isRingWebRtc = isScryptedLiveCamera(cam);
  // Ring snapshots throttle upstream to save battery, so poll gently (10s) vs 2s for local RTSP/go2rtc
  const pollMs = isRingWebRtc ? 10000 : 2000;

  const fetchNextFrame = useCallback(() => {
    const nextUrl = `/api/cameras/${cam.id}/snapshot?t=${Date.now()}`;
    const img = new Image();
    img.onload = () => {
      if (!mountedRef.current) return;
      setSrc(nextUrl);
      setStatus('live');
      setLastUpdated(
        new Date().toLocaleTimeString('en-US', {
          hour: 'numeric',
          minute: '2-digit',
          second: '2-digit'
        })
      );
    };
    img.onerror = () => {
      if (!mountedRef.current) return;
      setStatus((prev) => (prev === 'live' ? 'live' : 'error'));
    };
    img.src = nextUrl;
  }, [cam.id]);

  useEffect(() => {
    mountedRef.current = true;
    fetchNextFrame();
    return () => {
      mountedRef.current = false;
    };
  }, [fetchNextFrame, refreshTick]);

  useEffect(() => {
    if (paused) return;
    const id = setInterval(fetchNextFrame, pollMs);
    return () => clearInterval(id);
  }, [paused, fetchNextFrame, pollMs]);

  return (
    <div
      onClick={() => onOpenFullscreen(cam)}
      className="group rounded-2xl overflow-hidden border shadow-[0_2px_10px_rgba(15,23,42,0.06)] hover:shadow-lg transition-all cursor-pointer flex flex-col"
      style={{
        backgroundColor: 'var(--surface-bg)',
        borderColor: 'var(--border-color)'
      }}
    >
      {/* 16:9 Live Preview Frame */}
      <div className="relative aspect-video bg-neutral-950 overflow-hidden flex items-center justify-center">
        {src ? (
          <img
            src={src}
            alt={cam.name}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.015]"
          />
        ) : status === 'error' ? (
          <div className="flex flex-col items-center gap-2 text-neutral-400">
            <VideoOff className="w-8 h-8 opacity-60" />
            <span className="text-[12.5px] font-medium">Feed unavailable — retrying</span>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 text-neutral-400">
            <RefreshCw className="w-6 h-6 animate-spin opacity-60" />
            <span className="text-[12.5px] font-medium">Connecting…</span>
          </div>
        )}

        {/* Top-left Status Indicator */}
        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-sm text-white text-[11px] font-semibold">
          <span
            className={`w-2 h-2 rounded-full ${
              status === 'live'
                ? paused
                  ? 'bg-amber-400'
                  : isRingWebRtc
                  ? 'bg-sky-400'
                  : 'bg-emerald-400 animate-pulse'
                : 'bg-slate-400'
            }`}
          />
          <span>
            {paused
              ? 'PAUSED'
              : status === 'live'
              ? isRingWebRtc
                ? 'SNAPSHOT'
                : 'LIVE'
              : 'CONNECTING'}
          </span>
        </div>

        {/* Top-right Controls */}
        <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
          <button
            type="button"
            onClick={(e) => onEdit(cam, e)}
            title="Edit camera"
            className="w-8 h-8 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center backdrop-blur-sm cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
          <div
            title="Open live video"
            className="w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center backdrop-blur-sm"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </div>
        </div>

        {/* Stream Mode Pill */}
        {isRingWebRtc ? (
          <span className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-sm text-[10.5px] font-semibold text-emerald-300 flex items-center gap-1">
            <Radio className="w-3 h-3" /> Tap for Live Ring Video
          </span>
        ) : cam.stream_url ? (
          <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-md bg-black/55 backdrop-blur-sm text-[10px] font-bold uppercase tracking-wider text-sky-300">
            HLS Video
          </span>
        ) : null}
      </div>

      {/* Camera Label Bar */}
      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Video className="w-4 h-4 shrink-0" style={{ color: 'var(--fab-blue)' }} />
          <span className="font-semibold text-[14px] truncate th-ink">{cam.name}</span>
        </div>
        <span className="text-[11px] tabular-nums shrink-0 th-ink-muted">
          {lastUpdated || cam.provider}
        </span>
      </div>
    </div>
  );
};

export const CamerasView: React.FC = () => {
  const [cameras, setCameras] = useState<CameraFeed[]>([]);
  const [paused, setPaused] = useState(false);
  const [layout, setLayout] = useState<'grid2' | 'row4'>('grid2');
  const [refreshTick, setRefreshTick] = useState(0);

  // Fullscreen live view state
  const [fullscreenCam, setFullscreenCam] = useState<CameraFeed | null>(null);
  const [fullscreenFrame, setFullscreenFrame] = useState('');
  const [videoFailed, setVideoFailed] = useState(false);
  const [rtcState, setRtcState] = useState<string>('');
  const [rtcError, setRtcError] = useState<string>('');
  const [rtcReady, setRtcReady] = useState(false);
  const [muted, setMuted] = useState(true);
  const [talking, setTalking] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const rtcHandleRef = useRef<ScryptedLiveHandle | null>(null);

  // Add / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [scryptedId, setScryptedId] = useState('');
  const [snapshotUrl, setSnapshotUrl] = useState('');
  const [streamUrl, setStreamUrl] = useState('');
  const [webrtcWsUrl, setWebrtcWsUrl] = useState('');
  const [provider, setProvider] = useState('go2rtc');
  const [fullscreenOpenTick, setFullscreenOpenTick] = useState(0);

  const loadCameras = async () => {
    const data = await api.getCameras();
    setCameras(data);
  };

  useEffect(() => {
    loadCameras();
  }, []);

  // Connect Scrypted WebRTC live video when opening a Ring camera in fullscreen!
  useEffect(() => {
    setVideoFailed(false);
    setRtcError('');
    setRtcReady(false);
    setMuted(true);
    setTalking(false);

    if (!fullscreenCam) return;
    setFullscreenOpenTick(Date.now());

    if (isScryptedLiveCamera(fullscreenCam) && videoRef.current) {
      const wsUrl = resolveCameraLiveWsUrl(fullscreenCam);
      setRtcState('waking Ring camera…');
      const handle = openScryptedLive(wsUrl, videoRef.current, {
        wantTalk: true,
        onState: (st) => setRtcState(st),
        onError: (msg) => setRtcError(msg),
        onTrackReady: () => setRtcReady(true)
      });
      rtcHandleRef.current = handle;
      return () => {
        handle.stop();
        rtcHandleRef.current = null;
      };
    }
    return undefined;
  }, [fullscreenCam]);

  // Fallback 1s snapshot polling only if neither WebRTC nor HLS is active
  useEffect(() => {
    if (!fullscreenCam) return;
    const isWebRtc = isScryptedLiveCamera(fullscreenCam) && !rtcError;
    const isHls = Boolean(fullscreenCam.stream_url) && !videoFailed;
    if (isWebRtc || isHls) return;

    let active = true;
    const poll = () => {
      const url = `/api/cameras/${fullscreenCam.id}/snapshot?t=${Date.now()}`;
      const img = new Image();
      img.onload = () => {
        if (active) setFullscreenFrame(url);
      };
      img.src = url;
    };
    poll();
    const id = setInterval(poll, 1000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [fullscreenCam, videoFailed, rtcError]);

  useEffect(() => {
    if (!fullscreenCam) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreenCam(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreenCam]);

  const handleToggleAudio = () => {
    if (!videoRef.current) return;
    const nextMuted = !muted;
    videoRef.current.muted = nextMuted;
    setMuted(nextMuted);
  };

  const handleToggleTalk = async () => {
    const handle = rtcHandleRef.current;
    if (!handle) return;
    if (talking) {
      handle.stopTalking();
      setTalking(false);
    } else {
      try {
        await handle.startTalking();
        setTalking(true);
        if (videoRef.current && muted) {
          videoRef.current.muted = false;
          setMuted(false);
        }
      } catch (err) {
        setRtcError(err instanceof Error ? err.message : 'Microphone unavailable');
      }
    }
  };

  const openAdd = () => {
    setEditId(null);
    setName('');
    setScryptedId('');
    setSnapshotUrl('');
    setStreamUrl('');
    setWebrtcWsUrl('');
    setProvider('go2rtc');
    setModalOpen(true);
  };

  const openEdit = (cam: CameraFeed, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditId(cam.id);
    setName(cam.name);
    setScryptedId(cam.scrypted_id || '');
    setSnapshotUrl(cam.snapshot_url);
    setStreamUrl(cam.stream_url);
    setWebrtcWsUrl(cam.webrtc_ws_url || '');
    setProvider(cam.provider || 'go2rtc');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const payload = {
      name: name.trim(),
      scrypted_id: scryptedId.trim(),
      snapshot_url: snapshotUrl.trim(),
      stream_url: streamUrl.trim(),
      webrtc_ws_url: webrtcWsUrl.trim(),
      provider
    };
    if (editId) {
      await api.updateCamera(editId, payload);
    } else {
      await api.createCamera(payload);
    }
    setModalOpen(false);
    await loadCameras();
  };

  const handleDelete = async () => {
    if (!editId) return;
    await api.deleteCamera(editId);
    setModalOpen(false);
    await loadCameras();
  };

  return (
    <div
      className="flex-1 overflow-y-auto p-5 pb-20 relative transition-colors duration-300"
      style={{ backgroundColor: 'var(--canvas-bg)' }}
    >
      {/* Top Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h2 className="font-editorial text-[26px] th-ink">Home Cameras</h2>
          <p className="text-[13px] th-ink-secondary">
            {cameras.length} {cameras.length === 1 ? 'camera' : 'cameras'} • Click any camera for
            live video (WebRTC for Ring, HLS for Porch feeds)
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Layout Switcher */}
          <div
            className="flex items-center p-1 rounded-full"
            style={{ backgroundColor: 'var(--control-bg)' }}
          >
            <button
              type="button"
              onClick={() => setLayout('grid2')}
              title="2×2 Grid"
              className="px-2.5 py-1 rounded-full text-[12px] font-semibold flex items-center gap-1 cursor-pointer"
              style={{
                backgroundColor: layout === 'grid2' ? 'var(--surface-bg)' : 'transparent',
                color: 'var(--ink-primary)'
              }}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>2×2</span>
            </button>
            <button
              type="button"
              onClick={() => setLayout('row4')}
              title="4-Across Strip"
              className="px-2.5 py-1 rounded-full text-[12px] font-semibold flex items-center gap-1 cursor-pointer"
              style={{
                backgroundColor: layout === 'row4' ? 'var(--surface-bg)' : 'transparent',
                color: 'var(--ink-primary)'
              }}
            >
              <Columns4 className="w-3.5 h-3.5" />
              <span>Row</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            title="Refresh snapshots now"
            className="px-3 py-1.5 rounded-full text-[12.5px] font-semibold flex items-center gap-1.5 cursor-pointer th-control"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className="px-3 py-1.5 rounded-full text-[12.5px] font-semibold flex items-center gap-1.5 cursor-pointer th-control"
          >
            {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            <span>{paused ? 'Resume' : 'Pause'}</span>
          </button>
        </div>
      </div>

      {/* Camera Feed Grid */}
      {cameras.length > 0 ? (
        <div
          className={
            layout === 'row4'
              ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4'
              : 'grid grid-cols-1 md:grid-cols-2 gap-5 max-w-6xl mx-auto'
          }
        >
          {cameras.map((cam) => (
            <CameraTile
              key={cam.id}
              cam={cam}
              paused={paused}
              refreshTick={refreshTick}
              onOpenFullscreen={setFullscreenCam}
              onEdit={openEdit}
            />
          ))}
        </div>
      ) : (
        <div
          className="rounded-3xl border border-dashed p-12 text-center max-w-lg mx-auto"
          style={{ borderColor: 'var(--border-color)', color: 'var(--ink-muted)' }}
        >
          <Video className="w-10 h-10 mx-auto mb-3 opacity-50" />
          <p className="text-[14px] font-medium">No cameras configured yet.</p>
          <button
            onClick={openAdd}
            className="mt-4 px-5 py-2 rounded-full text-white text-[13px] font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--fab-blue)' }}
          >
            + Add Camera Feed
          </button>
        </div>
      )}

      {/* Floating Add Camera FAB */}
      <button
        onClick={openAdd}
        title="Add Camera"
        className="fixed bottom-6 right-6 w-13 h-13 rounded-full text-white shadow-lg hover:scale-105 active:scale-95 transition-transform flex items-center justify-center z-30 cursor-pointer"
        style={{ backgroundColor: 'var(--fab-blue)' }}
      >
        <Plus className="w-6 h-6 stroke-[2.4]" />
      </button>

      {/* ==================== FULLSCREEN LIVE VIEW MODAL ==================== */}
      {fullscreenCam && (
        <div
          className="pwa-overlay-fullscreen z-[90] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setFullscreenCam(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-5xl rounded-3xl overflow-hidden bg-neutral-950 border border-white/10 shadow-2xl flex flex-col"
          >
            <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 text-white">
              <div className="flex items-center gap-2.5">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    isScryptedLiveCamera(fullscreenCam)
                      ? rtcReady
                        ? 'bg-emerald-400 animate-pulse'
                        : 'bg-amber-400 animate-pulse'
                      : 'bg-emerald-400 animate-pulse'
                  }`}
                />
                <h3 className="font-editorial text-[22px] leading-none">{fullscreenCam.name}</h3>
                <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-white/10 text-white/80">
                  {isScryptedLiveCamera(fullscreenCam)
                    ? rtcError
                      ? 'Snapshot Fallback'
                      : rtcReady
                      ? 'Live Ring WebRTC'
                      : `Connecting (${rtcState || 'starting'})`
                    : fullscreenCam.stream_url && !videoFailed
                    ? 'HLS Live Stream'
                    : 'Live 1s Feed'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {isScryptedLiveCamera(fullscreenCam) && !rtcError && (
                  <>
                    <button
                      type="button"
                      onClick={handleToggleAudio}
                      className={`px-3 py-1.5 rounded-full text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                        !muted
                          ? 'bg-emerald-500 text-white'
                          : 'bg-white/10 hover:bg-white/20 text-white'
                      }`}
                    >
                      {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                      <span>{muted ? 'Listen' : 'Listening'}</span>
                    </button>

                    {canUseMicrophone() && (
                      <button
                        type="button"
                        onClick={handleToggleTalk}
                        className={`px-3 py-1.5 rounded-full text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                          talking
                            ? 'bg-rose-500 text-white animate-pulse'
                            : 'bg-white/10 hover:bg-white/20 text-white'
                        }`}
                      >
                        {talking ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                        <span>{talking ? 'Talking…' : 'Talk'}</span>
                      </button>
                    )}
                  </>
                )}

                <button
                  onClick={() => setFullscreenCam(null)}
                  className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="relative aspect-video bg-black flex items-center justify-center">
              {isScryptedLiveCamera(fullscreenCam) && !rtcError ? (
                <>
                  <video
                    ref={videoRef}
                    poster={`/api/cameras/${fullscreenCam.id}/snapshot?open=${fullscreenOpenTick}`}
                    autoPlay
                    playsInline
                    muted={muted}
                    className="w-full h-full object-contain"
                  />
                  {!rtcReady && (
                    <div className="absolute bottom-4 left-4 px-3.5 py-2 rounded-full bg-black/70 backdrop-blur-md text-white text-[12.5px] font-medium flex items-center gap-2">
                      <RefreshCw className="w-4 h-4 animate-spin text-sky-400" />
                      <span>Waking Ring live stream ({rtcState || 'connecting'})…</span>
                    </div>
                  )}
                </>
              ) : fullscreenCam.stream_url && !videoFailed ? (
                <video
                  key={fullscreenCam.stream_url}
                  src={resolveCameraStreamUrl(fullscreenCam.stream_url)}
                  poster={`/api/cameras/${fullscreenCam.id}/snapshot`}
                  autoPlay
                  playsInline
                  controls
                  muted
                  onError={() => setVideoFailed(true)}
                  className="w-full h-full object-contain"
                />
              ) : fullscreenFrame ? (
                <img
                  src={fullscreenFrame}
                  alt={fullscreenCam.name}
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="text-neutral-400 flex items-center gap-2">
                  <RefreshCw className="w-5 h-5 animate-spin" />
                  <span>Loading live feed…</span>
                </div>
              )}

              {rtcError && (
                <div className="absolute top-3 left-3 px-3 py-1.5 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[12px]">
                  Live WebRTC note: {rtcError} — showing snapshot feed.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== ADD / EDIT CAMERA MODAL ==================== */}
      {modalOpen && (
        <div
          className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4 z-50"
          onClick={() => setModalOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSave}
            className="rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-4 animate-fadeIn border"
            style={{
              backgroundColor: 'var(--surface-bg)',
              borderColor: 'var(--border-color)'
            }}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-editorial text-[24px] th-ink">
                {editId ? 'Edit Camera' : 'Add Camera'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer th-control"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                Camera Name
              </label>
              <input
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Front Porch, Backyard, Garage..."
                className="w-full px-3.5 py-2.5 rounded-xl text-[14px] th-input"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                Source / Provider
              </label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
              >
                <option value="go2rtc">go2rtc (HLS)</option>
                <option value="ring-scrypted">Ring / Scrypted (WebRTC)</option>
                <option value="custom">Custom HTTP</option>
              </select>
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                Scrypted Device ID (Ring Live &amp; Snapshots)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={scryptedId}
                onChange={(e) => setScryptedId(e.target.value)}
                placeholder="12 (leave blank for go2rtc / HTTP cameras)"
                className="w-full px-3.5 py-2 rounded-xl text-[13px] th-input"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                Snapshot URL (JPEG / go2rtc)
              </label>
              <input
                type="url"
                required={!scryptedId.trim()}
                value={snapshotUrl}
                onChange={(e) => setSnapshotUrl(e.target.value)}
                placeholder="http://home-server.local:1985/api/frame.jpeg?src=front_porch"
                className="w-full px-3.5 py-2 rounded-xl text-[13px] th-input"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                HLS Live Stream URL (Optional .m3u8)
              </label>
              <input
                type="url"
                value={streamUrl}
                onChange={(e) => setStreamUrl(e.target.value)}
                placeholder="http://home-server.local:1985/api/stream.m3u8?src=front_porch&mp4"
                className="w-full px-3.5 py-2 rounded-xl text-[13px] th-input"
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              {editId ? (
                <button
                  type="button"
                  onClick={handleDelete}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-rose-500 hover:bg-rose-500/10 text-[13px] font-semibold cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  Delete
                </button>
              ) : (
                <div />
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-[13px] font-semibold cursor-pointer th-control"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-white text-[13px] font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--fab-blue)' }}
                >
                  Save Camera
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
