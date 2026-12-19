import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, BellRing, Mic, MicOff, RefreshCw, Video, Volume2, VolumeX, X } from 'lucide-react';
import type { CameraFeed } from '../types';
import {
  getCameraPopupHeaderMeta,
  resolveCameraLiveWsUrl,
  resolveCameraStreamUrl
} from '../utils/cameraPopup';
import {
  canUseMicrophone,
  openScryptedLive,
  type ScryptedLiveHandle
} from '../utils/scryptedWebrtc';

interface DoorbellPopupProps {
  camera: CameraFeed;
  kind?: string;
  eventId?: number;
  autoDismissSec?: number;
  onDismiss: () => void;
  onAutoDismiss?: () => void;
}

/**
 * Full-attention Live Camera & Ring Doorbell Pop-Up Overlay.
 * Appears over ANY active tab (and wakes the Vintage Art Screensaver!), connects via
 * same-origin Scrypted WebRTC live video (or HLS for Porch cameras), shows a live
 * snapshot immediately while Ring wakes, supports Listen & Talk, and smoothly
 * auto-dismisses unless you're actively listening or talking.
 */
export const DoorbellPopup: React.FC<DoorbellPopupProps> = ({
  camera,
  kind = 'ring',
  eventId = 0,
  autoDismissSec = 35,
  onDismiss,
  onAutoDismiss
}) => {
  const [rtcState, setRtcState] = useState('waking Ring…');
  const [rtcReady, setRtcReady] = useState(false);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [rtcError, setRtcError] = useState('');
  const [videoFailed, setVideoFailed] = useState(false);
  const [muted, setMuted] = useState(true);
  const [talking, setTalking] = useState(false);
  const [remaining, setRemaining] = useState(autoDismissSec);
  const [fallbackSrc, setFallbackSrc] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const handleRef = useRef<ScryptedLiveHandle | null>(null);
  const headerMeta = getCameraPopupHeaderMeta(kind);

  const liveWsUrl = useMemo(
    () => resolveCameraLiveWsUrl(camera),
    [camera.id, camera.scrypted_id, camera.webrtc_ws_url]
  );
  const resolvedStreamUrl = useMemo(
    () => resolveCameraStreamUrl(camera.stream_url),
    [camera.stream_url]
  );
  const posterUrl = useMemo(
    () => `/api/cameras/${camera.id}/snapshot?open=${eventId}`,
    [camera.id, eventId]
  );

  useEffect(() => {
    setRemaining(autoDismissSec);
    setMuted(true);
    setTalking(false);
    setVideoPlaying(false);
    setVideoFailed(false);
    setFallbackSrc('');
  }, [autoDismissSec, camera.id, kind, eventId]);

  // Connect live WebRTC stream for Ring cameras via same-origin relay
  useEffect(() => {
    setRtcReady(false);
    setVideoPlaying(false);
    setRtcError('');
    if (!liveWsUrl || !videoRef.current) return;
    setRtcState('waking Ring…');
    const handle = openScryptedLive(liveWsUrl, videoRef.current, {
      wantTalk: true,
      onState: (st) => setRtcState(st),
      onError: (msg) => setRtcError(msg),
      onTrackReady: () => setRtcReady(true)
    });
    handleRef.current = handle;
    return () => {
      handle.stop();
      handleRef.current = null;
    };
  }, [liveWsUrl, eventId]);

  // Show live 1s snapshots underneath while WebRTC is waking or whenever video falls back
  useEffect(() => {
    const isWebRtcPlaying = Boolean(liveWsUrl) && !rtcError && videoPlaying;
    const isHlsActive = !liveWsUrl && Boolean(resolvedStreamUrl) && !videoFailed;
    if (isWebRtcPlaying || isHlsActive) return;

    let active = true;
    const poll = () => {
      const url = `/api/cameras/${camera.id}/snapshot?t=${Date.now()}`;
      const img = new Image();
      img.onload = () => {
        if (active) setFallbackSrc(url);
      };
      img.src = url;
    };
    poll();
    const id = setInterval(poll, 1000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [camera.id, liveWsUrl, resolvedStreamUrl, rtcError, videoPlaying, videoFailed, eventId]);

  // Auto-dismiss countdown (pauses while actively Listening or Talking!)
  useEffect(() => {
    if (autoDismissSec <= 0 || !muted || talking) return;
    const id = setInterval(() => {
      setRemaining((r) => {
        if (r <= 1) {
          (onAutoDismiss || onDismiss)();
          return 0;
        }
        return r - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [autoDismissSec, muted, talking, onDismiss, onAutoDismiss]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDismiss]);

  const handleToggleAudio = () => {
    if (!videoRef.current) return;
    const next = !muted;
    videoRef.current.muted = next;
    setMuted(next);
  };

  const handleToggleTalk = async () => {
    const handle = handleRef.current;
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

  const pct = autoDismissSec > 0 ? Math.max(0, (remaining / autoDismissSec) * 100) : 100;

  return (
    <div
      className="pwa-overlay-fullscreen z-[120] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn"
      onClick={onDismiss}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        data-popup-kind={headerMeta.mode}
        data-stream-mode={
          liveWsUrl && !rtcError
            ? videoPlaying
              ? 'webrtc-live'
              : 'webrtc-connecting'
            : resolvedStreamUrl && !videoFailed
            ? 'hls'
            : 'snapshot'
        }
        className="w-full max-w-5xl rounded-3xl overflow-hidden bg-neutral-950 border border-white/15 shadow-2xl flex flex-col"
      >
        {/* Attention Header */}
        <div className="px-5 py-3.5 bg-gradient-to-r from-sky-950/90 via-neutral-900 to-neutral-950 border-b border-white/10 flex flex-wrap items-center justify-between gap-3 text-white">
          <div className="flex items-center gap-3">
            {headerMeta.icon === 'bell' ? (
              <div
                data-popup-icon="bell"
                className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center"
              >
                <BellRing
                  className={`w-5 h-5 text-amber-400 ${headerMeta.animateBell ? 'animate-bounce' : ''}`}
                />
              </div>
            ) : headerMeta.icon === 'video' ? (
              <div
                data-popup-icon="video"
                className="w-10 h-10 rounded-2xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center"
              >
                <Video className="w-5 h-5 text-sky-400" />
              </div>
            ) : (
              <div
                data-popup-icon="motion"
                className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center"
              >
                <Activity className="w-5 h-5 text-emerald-400" />
              </div>
            )}
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-editorial text-[24px] leading-none">{camera.name}</h2>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider ${
                    headerMeta.mode === 'ring'
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-emerald-500/20 text-emerald-300'
                  }`}
                >
                  {headerMeta.badgeLabel}
                </span>
              </div>
              <div className="text-[12px] text-white/65 mt-0.5">
                {liveWsUrl
                  ? rtcReady || videoPlaying
                    ? 'Connected · Live Ring WebRTC'
                    : rtcError
                    ? 'Showing live snapshot feed'
                    : `Connecting (${rtcState})…`
                  : resolvedStreamUrl && !videoFailed
                  ? 'Live HLS Video'
                  : 'Live Snapshot Feed'}
                {autoDismissSec > 0 && muted && !talking && ` • Closing in ${remaining}s`}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {liveWsUrl && !rtcError && (
              <>
                <button
                  type="button"
                  onClick={handleToggleAudio}
                  className={`px-3.5 py-2 rounded-full text-[13px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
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
                    className={`px-3.5 py-2 rounded-full text-[13px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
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
              type="button"
              data-act="popup-dismiss"
              onClick={onDismiss}
              className="px-4 py-2 rounded-full bg-white/15 hover:bg-white/25 text-white text-[13px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
              Dismiss
            </button>
          </div>
        </div>

        {/* Live Video Stage */}
        <div className="relative aspect-video bg-black flex items-center justify-center overflow-hidden">
          {liveWsUrl && !rtcError ? (
            <>
              {fallbackSrc && !videoPlaying && (
                <img
                  src={fallbackSrc}
                  alt={camera.name}
                  className="absolute inset-0 w-full h-full object-contain"
                />
              )}
              <video
                ref={videoRef}
                poster={posterUrl}
                autoPlay
                playsInline
                muted={muted}
                onPlaying={() => setVideoPlaying(true)}
                onLoadedData={(e) => {
                  if (e.currentTarget.videoWidth > 0) setVideoPlaying(true);
                }}
                className={`relative z-[1] w-full h-full object-contain transition-opacity duration-300 ${
                  videoPlaying ? 'opacity-100' : 'opacity-0'
                }`}
              />
              {!videoPlaying && (
                <div className="absolute bottom-4 left-4 z-[2] px-3.5 py-2 rounded-full bg-black/70 backdrop-blur-md text-white text-[12.5px] font-medium flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin text-sky-400" />
                  <span>Waking Ring live stream ({rtcState})…</span>
                </div>
              )}
            </>
          ) : resolvedStreamUrl && !videoFailed ? (
            <video
              key={resolvedStreamUrl}
              src={resolvedStreamUrl}
              poster={posterUrl}
              autoPlay
              playsInline
              controls
              muted
              onError={() => setVideoFailed(true)}
              className="w-full h-full object-contain"
            />
          ) : fallbackSrc ? (
            <img src={fallbackSrc} alt={camera.name} className="w-full h-full object-contain" />
          ) : (
            <div className="text-neutral-400 flex items-center gap-2">
              <RefreshCw className="w-5 h-5 animate-spin" />
              <span>Loading feed…</span>
            </div>
          )}
        </div>

        {/* Smooth Auto-Dismiss Progress Bar */}
        {autoDismissSec > 0 && (
          <div className="h-1 bg-white/10">
            <div
              className="h-full bg-amber-400 transition-all duration-1000 linear"
              style={{ width: `${muted && !talking ? pct : 100}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
};
