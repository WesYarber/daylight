import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Baby,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  RefreshCw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X
} from 'lucide-react';
import type { CameraFeed } from '../types';
import { resolveCameraLiveWsUrl, resolveCameraStreamUrl } from '../utils/cameraPopup';
import {
  canUseMicrophone,
  openScryptedLive,
  type ScryptedLiveHandle
} from '../utils/scryptedWebrtc';
import {
  analyzeCrySpectrum,
  computeMotionScore,
  createCryDetector,
  createMotionDetector,
  type CryAlertState,
  type MotionAlertState
} from '../utils/babyMonitorDetection';

interface BabyMonitorPopupProps {
  camera: CameraFeed;
  minimized: boolean;
  motionSensitivity: number;
  crySensitivity: number;
  motionHoldSec: number;
  externalAudioPulseAt?: number;
  onToggleMinimize: () => void;
  onDismiss: () => void;
  onUpdateTuning?: (patch: {
    babyMonitorMotionSensitivity?: string;
    babyMonitorCrySensitivity?: string;
    babyMonitorMotionHoldSec?: string;
  }) => void;
}

export const BabyMonitorPopup: React.FC<BabyMonitorPopupProps> = ({
  camera,
  minimized,
  motionSensitivity,
  crySensitivity,
  motionHoldSec,
  externalAudioPulseAt = 0,
  onToggleMinimize,
  onDismiss,
  onUpdateTuning
}) => {
  const [rtcState, setRtcState] = useState('connecting…');
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [rtcError, setRtcError] = useState('');
  const [videoFailed, setVideoFailed] = useState(false);
  const [muted, setMuted] = useState(true);
  const [talking, setTalking] = useState(false);
  const [fallbackSrc, setFallbackSrc] = useState('');
  const [tuningOpen, setTuningOpen] = useState(false);
  const [audioCtxSuspended, setAudioCtxSuspended] = useState(false);

  // Live detection telemetry
  const [motionState, setMotionState] = useState<MotionAlertState>('calm');
  const [motionLevel, setMotionLevel] = useState(0);
  const [cryState, setCryState] = useState<CryAlertState>('quiet');
  const [cryLevel, setCryLevel] = useState(0);
  const [serverAudioActive, setServerAudioActive] = useState(false);

  // Local slider mirrors for snappy tuning
  const [localMotionSens, setLocalMotionSens] = useState(motionSensitivity);
  const [localCrySens, setLocalCrySens] = useState(crySensitivity);
  const [localHoldSec, setLocalHoldSec] = useState(motionHoldSec);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const handleRef = useRef<ScryptedLiveHandle | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const monitorGainRef = useRef<GainNode | null>(null);
  const mutedRef = useRef(true);
  mutedRef.current = muted;
  const motionDetectorRef = useRef(
    createMotionDetector({ sensitivity: motionSensitivity, holdSec: motionHoldSec })
  );
  const cryDetectorRef = useRef(createCryDetector({ sensitivity: crySensitivity }));

  useEffect(() => {
    setLocalMotionSens(motionSensitivity);
    motionDetectorRef.current.configure({ sensitivity: motionSensitivity });
  }, [motionSensitivity]);

  useEffect(() => {
    setLocalHoldSec(motionHoldSec);
    motionDetectorRef.current.configure({ holdSec: motionHoldSec });
  }, [motionHoldSec]);

  useEffect(() => {
    setLocalCrySens(crySensitivity);
    cryDetectorRef.current.configure({ sensitivity: crySensitivity });
  }, [crySensitivity]);

  // Scrypted server-side AudioSensor backup pulse (helps on silent autoplay wall tablets before first tap)
  useEffect(() => {
    if (!externalAudioPulseAt) return;
    setServerAudioActive(true);
    const t = window.setTimeout(() => setServerAudioActive(false), 6500);
    return () => window.clearTimeout(t);
  }, [externalAudioPulseAt]);

  const liveWsUrl = useMemo(
    () => resolveCameraLiveWsUrl(camera),
    [camera.id, camera.scrypted_id, camera.webrtc_ws_url]
  );
  const resolvedStreamUrl = useMemo(
    () => resolveCameraStreamUrl(camera.stream_url),
    [camera.stream_url]
  );

  // Attach Web Audio cleanup chain (high-pass + low-pass + gentle compressor) for both
  // accurate cry detection (silently while muted) and cleaner, hiss-reduced listening playback.
  const attachAudioAnalyzer = (ms: MediaStream) => {
    const audioTracks = ms.getAudioTracks();
    if (!audioTracks.length) return;
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    try {
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
        analyserRef.current = null;
        monitorGainRef.current = null;
      }
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(new MediaStream(audioTracks));

      // Remove low-frequency AC hum/rumble (<160 Hz) and harsh mic hiss (>3600 Hz)
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 160;
      hp.Q.value = 0.7;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3600;
      lp.Q.value = 0.7;

      // Gentle dynamics compressor prevents harsh static pops while keeping voices clear
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -24;
      comp.knee.value = 18;
      comp.ratio.value = 4;
      comp.attack.value = 0.01;
      comp.release.value = 0.15;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      // Calibrated dBFS window so quiet -43 dB room noise stays low instead of saturating the meter
      analyser.minDecibels = -75;
      analyser.maxDecibels = -10;
      analyser.smoothingTimeConstant = 0.65;

      const gain = ctx.createGain();
      gain.gain.value = mutedRef.current ? 0 : 1.4;

      source.connect(hp);
      hp.connect(lp);
      lp.connect(comp);
      comp.connect(analyser);
      comp.connect(gain);
      gain.connect(ctx.destination);

      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      monitorGainRef.current = gain;
      setAudioCtxSuspended(ctx.state === 'suspended');
      ctx.onstatechange = () => {
        setAudioCtxSuspended(ctx.state === 'suspended');
      };
    } catch {
      // browser blocked Web Audio; Scrypted AudioSensor fallback still active
    }
  };

  // Connect WebRTC stream
  useEffect(() => {
    setVideoPlaying(false);
    setRtcError('');
    setVideoFailed(false);
    if (!liveWsUrl || !videoRef.current) return;
    setRtcState('connecting…');
    const handle = openScryptedLive(liveWsUrl, videoRef.current, {
      wantTalk: true,
      connectTimeoutMs: 15000,
      audioJitterBufferSec: 0.25,
      onState: (st) => setRtcState(st),
      onError: (msg) => setRtcError(msg),
      onStream: (ms) => {
        streamRef.current = ms;
        if (!analyserRef.current && ms.getAudioTracks().length > 0) {
          attachAudioAnalyzer(ms);
        }
      }
    });
    handleRef.current = handle;
    return () => {
      handle.stop();
      handleRef.current = null;
      streamRef.current = null;
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
        analyserRef.current = null;
        monitorGainRef.current = null;
      }
    };
  }, [liveWsUrl]);

  // Snapshot fallback while connecting or if stream fails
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
    const id = window.setInterval(poll, 1500);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [camera.id, liveWsUrl, resolvedStreamUrl, rtcError, videoPlaying, videoFailed]);

  // Lightweight Video Motion Detection loop (~3 fps on a tiny 64x48 offscreen canvas)
  useEffect(() => {
    if (!videoPlaying) return;
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 48;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    let prevFrame: Uint8ClampedArray | null = null;
    motionDetectorRef.current.reset();

    const timer = window.setInterval(() => {
      const vid = videoRef.current;
      if (!vid || vid.readyState < 2 || vid.videoWidth === 0) return;
      try {
        ctx.drawImage(vid, 0, 0, 64, 48);
        const curr = ctx.getImageData(0, 0, 64, 48).data;
        if (prevFrame) {
          const score = computeMotionScore(prevFrame, curr);
          const res = motionDetectorRef.current.update(score);
          setMotionLevel(res.level);
          setMotionState(res.state);
        }
        prevFrame = new Uint8ClampedArray(curr);
      } catch {
        // cross-origin video frame fallback
      }
    }, 330);

    return () => window.clearInterval(timer);
  }, [videoPlaying]);

  // Lightweight Audio Cry/Sound Detection loop (~5 Hz on AnalyserNode)
  useEffect(() => {
    cryDetectorRef.current.reset();
    const timer = window.setInterval(() => {
      const analyser = analyserRef.current;
      const ctx = audioCtxRef.current;
      if (!analyser || !ctx || ctx.state !== 'running') return;
      const bins = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(bins);
      const { cryEnergy } = analyzeCrySpectrum(bins, ctx.sampleRate, analyser.fftSize);
      const res = cryDetectorRef.current.update(cryEnergy);
      setCryLevel(res.level);
      setCryState(res.state);
    }, 200);
    return () => window.clearInterval(timer);
  }, []);

  const resumeAudioContext = () => {
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
  };

  const setListeningOutput = (shouldListen: boolean) => {
    const isIos =
      typeof navigator !== 'undefined' &&
      (/iPhone|iPad|iPod/i.test(navigator.userAgent) ||
        (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
    const ctx = audioCtxRef.current;
    const gain = monitorGainRef.current;
    if (!isIos && ctx && gain) {
      if (shouldListen && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      // Route listening through the filtered Web Audio chain; keep raw <video> muted to prevent double playback
      gain.gain.value = shouldListen ? 1.4 : 0;
      if (videoRef.current) videoRef.current.muted = true;
    } else if (videoRef.current) {
      if (gain) gain.gain.value = 0;
      videoRef.current.muted = !shouldListen;
    }
    setMuted(!shouldListen);
  };

  const toggleSound = () => {
    resumeAudioContext();
    setListeningOutput(muted);
  };

  const toggleTalk = async () => {
    resumeAudioContext();
    const handle = handleRef.current;
    if (!handle) return;
    if (talking) {
      handle.stopTalking();
      setTalking(false);
    } else {
      try {
        await handle.startTalking();
        setTalking(true);
        if (muted) {
          setListeningOutput(true);
        }
      } catch (err) {
        setRtcError(err instanceof Error ? err.message : 'Microphone unavailable');
      }
    }
  };

  // Unified visual alert severity: Crying > Awake/Moving > Stirring > Calm
  const isCrying = cryState === 'crying' || serverAudioActive;
  const isAwake = motionState === 'awake';
  const isStirring = motionState === 'stirring' || cryState === 'sound';

  const alertLevel: 'crying' | 'awake' | 'stirring' | 'calm' = isCrying
    ? 'crying'
    : isAwake
      ? 'awake'
      : isStirring
        ? 'stirring'
        : 'calm';

  const statusMeta = {
    crying: {
      label: 'Crying / Sound Detected',
      pillClass: 'bg-rose-500 text-white animate-pulse',
      borderColor: '#f43f5e',
      ringClass: 'ring-4 ring-rose-500/70 shadow-[0_0_60px_rgba(244,63,94,0.6)]',
      backdropTint: 'rgba(136, 19, 55, 0.52)'
    },
    awake: {
      label: 'Moving · Awake',
      pillClass: 'bg-amber-500 text-white',
      borderColor: '#f59e0b',
      ringClass: 'ring-4 ring-amber-400/70 shadow-[0_0_55px_rgba(245,158,11,0.5)]',
      backdropTint: 'rgba(120, 53, 15, 0.44)'
    },
    stirring: {
      label: 'Stirring',
      pillClass: 'bg-amber-500/20 text-amber-300 border border-amber-400/40',
      borderColor: 'rgba(251, 191, 36, 0.45)',
      ringClass: 'ring-2 ring-amber-400/40',
      backdropTint: 'rgba(0, 0, 0, 0.78)'
    },
    calm: {
      label: 'Sleeping · Calm',
      pillClass: 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30',
      borderColor: 'rgba(255, 255, 255, 0.14)',
      ringClass: '',
      backdropTint: 'rgba(0, 0, 0, 0.8)'
    }
  }[alertLevel];

  // Keep a single persistent <video> element mounted whether Fullscreen or Minimized PiP
  // so minimizing/expanding never drops or restarts the WebRTC connection!
  return (
    <div
      onClick={minimized ? undefined : resumeAudioContext}
      className={
        minimized
          ? 'fixed bottom-4 right-4 z-[115] w-[320px] sm:w-[360px] animate-fadeIn'
          : 'pwa-overlay-fullscreen z-[115] backdrop-blur-md flex items-center justify-center p-3 sm:p-5 transition-colors duration-500 animate-fadeIn'
      }
      style={minimized ? undefined : { backgroundColor: statusMeta.backdropTint }}
    >
      <div
        data-baby-alert={alertLevel}
        className={`w-full ${
          minimized ? 'rounded-2xl' : 'max-w-5xl rounded-[30px]'
        } overflow-hidden bg-neutral-950 border-2 shadow-2xl flex flex-col transition-all duration-300 ${
          statusMeta.ringClass
        }`}
        style={{ borderColor: statusMeta.borderColor }}
      >
        {/* Header Bar */}
        <div
          className={`${
            minimized ? 'px-3 py-2' : 'px-5 py-3.5'
          } bg-gradient-to-r from-neutral-900 via-neutral-900 to-neutral-950 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 text-white`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`${
                minimized ? 'w-7 h-7 rounded-lg' : 'w-10 h-10 rounded-2xl'
              } flex items-center justify-center shrink-0 ${
                alertLevel === 'crying'
                  ? 'bg-rose-500 text-white animate-pulse'
                  : alertLevel === 'awake'
                    ? 'bg-amber-500 text-white'
                    : 'bg-teal-500/20 text-teal-300 border border-teal-400/30'
              }`}
            >
              <Baby className={minimized ? 'w-4 h-4' : 'w-5 h-5'} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`${minimized ? 'text-[13px]' : 'font-editorial text-[22px]'} font-semibold leading-none truncate`}>
                  {camera.name}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-bold uppercase tracking-wider ${statusMeta.pillClass}`}
                >
                  {statusMeta.label}
                </span>
              </div>
              {!minimized && (
                <div className="text-[11.5px] text-white/60 mt-0.5 flex items-center gap-2">
                  <span>
                    {liveWsUrl
                      ? videoPlaying
                        ? 'Live WebRTC'
                        : rtcError
                          ? 'Snapshot fallback'
                          : `Connecting (${rtcState})…`
                      : 'Live feed'}
                  </span>
                  <span>·</span>
                  <span>{muted ? 'Speaker muted (visual alerts active)' : 'Audio live'}</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {!minimized && liveWsUrl && !rtcError && (
              <>
                <button
                  type="button"
                  onClick={toggleSound}
                  className={`px-3.5 py-2 rounded-full text-[12.5px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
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
                    onClick={toggleTalk}
                    className={`px-3 py-2 rounded-full text-[12.5px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                      talking
                        ? 'bg-rose-500 text-white animate-pulse'
                        : 'bg-white/10 hover:bg-white/20 text-white'
                    }`}
                  >
                    {talking ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                    <span className="hidden sm:inline">{talking ? 'Talking' : 'Talk'}</span>
                  </button>
                )}
              </>
            )}

            {!minimized && (
              <button
                type="button"
                onClick={() => {
                  resumeAudioContext();
                  setTuningOpen((v) => !v);
                }}
                className={`px-3 py-2 rounded-full text-[12.5px] font-semibold flex items-center gap-1.5 cursor-pointer ${
                  tuningOpen ? 'bg-sky-500 text-white' : 'bg-white/10 hover:bg-white/20 text-white'
                }`}
                title="Adjust motion & cry sensitivity"
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span className="hidden sm:inline">Tune</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                resumeAudioContext();
                onToggleMinimize();
              }}
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
              title={minimized ? 'Expand Baby Monitor' : 'Minimize to corner'}
            >
              {minimized ? <Maximize2 className="w-4 h-4" /> : <Minimize2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onDismiss}
              className="w-8 h-8 rounded-full bg-white/15 hover:bg-rose-500/80 text-white flex items-center justify-center cursor-pointer"
              title="Close Baby Monitor"
              aria-label="Close Baby Monitor"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Video Stage */}
        <div
          onClick={minimized ? onToggleMinimize : resumeAudioContext}
          className={`relative aspect-video bg-black flex items-center justify-center overflow-hidden ${
            minimized ? 'cursor-pointer' : ''
          }`}
        >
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
                autoPlay
                playsInline
                muted={muted}
                onPlaying={() => setVideoPlaying(true)}
                onLoadedData={(ev) => {
                  if (ev.currentTarget.videoWidth > 0) setVideoPlaying(true);
                }}
                className={`relative z-[1] w-full h-full object-contain transition-opacity duration-300 ${
                  videoPlaying ? 'opacity-100' : 'opacity-0'
                }`}
              />
              {!videoPlaying && (
                <div className="absolute bottom-3 left-3 z-[2] px-3 py-1.5 rounded-full bg-black/75 text-white text-[12px] flex items-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-teal-400" />
                  <span>Connecting to {camera.name}…</span>
                </div>
              )}
            </>
          ) : resolvedStreamUrl && !videoFailed ? (
            <video
              ref={videoRef}
              key={resolvedStreamUrl}
              src={resolvedStreamUrl}
              autoPlay
              playsInline
              muted={muted}
              onPlaying={() => setVideoPlaying(true)}
              onError={() => setVideoFailed(true)}
              className="w-full h-full object-contain"
            />
          ) : fallbackSrc ? (
            <img src={fallbackSrc} alt={camera.name} className="w-full h-full object-contain" />
          ) : (
            <div className="text-neutral-400 flex items-center gap-2 text-[13px]">
              <RefreshCw className="w-4 h-4 animate-spin" />
              <span>Connecting…</span>
            </div>
          )}

          {/* Full-edge translucent visual alert glow overlay (visible across the room while muted!) */}
          {(alertLevel === 'crying' || alertLevel === 'awake') && (
            <div
              className={`absolute inset-0 z-[3] pointer-events-none transition-opacity ${
                alertLevel === 'crying' ? 'animate-pulse' : ''
              }`}
              style={{
                boxShadow:
                  alertLevel === 'crying'
                    ? 'inset 0 0 70px rgba(244, 63, 94, 0.65)'
                    : 'inset 0 0 60px rgba(245, 158, 11, 0.5)'
              }}
            />
          )}

          {/* Prompt to tap once if browser suspended Web Audio before gesture */}
          {!minimized && audioCtxSuspended && videoPlaying && (
            <button
              type="button"
              onClick={(ev) => {
                ev.stopPropagation();
                resumeAudioContext();
              }}
              className="absolute top-3 left-3 z-[4] px-3 py-1.5 rounded-full bg-black/75 border border-white/20 text-white text-[11.5px] font-semibold cursor-pointer hover:bg-black/90"
            >
              Tap to activate live cry meter
            </button>
          )}
        </div>

        {/* Bottom Live Meters + Inline Tuning Controls */}
        {!minimized && (
          <div className="px-5 py-3 bg-neutral-950 border-t border-white/10 text-white space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-4 text-[12px]">
              {/* Motion Meter */}
              <div className="flex items-center gap-2.5 flex-1 min-w-[180px]">
                <Activity
                  className={`w-4 h-4 shrink-0 ${
                    isAwake ? 'text-amber-400' : isStirring ? 'text-amber-300' : 'text-white/45'
                  }`}
                />
                <span className="text-white/70 font-medium w-14">Motion</span>
                <div className="flex-1 h-2 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-200 ${
                      isAwake ? 'bg-amber-400' : 'bg-teal-400'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(2, motionLevel * 2))}%` }}
                  />
                </div>
                <span className="text-white/55 tabular-nums w-8 text-right">{motionLevel}%</span>
              </div>

              {/* Cry / Sound Meter */}
              <div className="flex items-center gap-2.5 flex-1 min-w-[180px]">
                <Volume2
                  className={`w-4 h-4 shrink-0 ${
                    isCrying ? 'text-rose-400 animate-pulse' : 'text-white/45'
                  }`}
                />
                <span className="text-white/70 font-medium w-14">Sound</span>
                <div className="flex-1 h-2 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-150 ${
                      isCrying ? 'bg-rose-500' : 'bg-sky-400'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(2, isCrying ? Math.max(cryLevel, 70) : cryLevel))}%` }}
                  />
                </div>
                <span className="text-white/55 tabular-nums w-8 text-right">{cryLevel}%</span>
              </div>
            </div>

            {tuningOpen && (
              <div className="pt-3 border-t border-white/10 grid grid-cols-1 sm:grid-cols-3 gap-4 text-[12px]">
                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-white/75 font-semibold">Motion Sensitivity</span>
                    <span className="text-amber-300 font-bold tabular-nums">{localMotionSens}/10</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    value={localMotionSens}
                    onChange={(ev) => {
                      const v = Number(ev.target.value);
                      setLocalMotionSens(v);
                      motionDetectorRef.current.configure({ sensitivity: v });
                    }}
                    onMouseUp={() =>
                      onUpdateTuning?.({ babyMonitorMotionSensitivity: String(localMotionSens) })
                    }
                    onTouchEnd={() =>
                      onUpdateTuning?.({ babyMonitorMotionSensitivity: String(localMotionSens) })
                    }
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-white/75 font-semibold">Ignore Brief Rolls</span>
                    <span className="text-amber-300 font-bold tabular-nums">{localHoldSec}s</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={8}
                    value={localHoldSec}
                    onChange={(ev) => {
                      const v = Number(ev.target.value);
                      setLocalHoldSec(v);
                      motionDetectorRef.current.configure({ holdSec: v });
                    }}
                    onMouseUp={() =>
                      onUpdateTuning?.({ babyMonitorMotionHoldSec: String(localHoldSec) })
                    }
                    onTouchEnd={() =>
                      onUpdateTuning?.({ babyMonitorMotionHoldSec: String(localHoldSec) })
                    }
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-white/75 font-semibold">Cry / Sound Sensitivity</span>
                    <span className="text-rose-300 font-bold tabular-nums">{localCrySens}/10</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    value={localCrySens}
                    onChange={(ev) => {
                      const v = Number(ev.target.value);
                      setLocalCrySens(v);
                      cryDetectorRef.current.configure({ sensitivity: v });
                    }}
                    onMouseUp={() =>
                      onUpdateTuning?.({ babyMonitorCrySensitivity: String(localCrySens) })
                    }
                    onTouchEnd={() =>
                      onUpdateTuning?.({ babyMonitorCrySensitivity: String(localCrySens) })
                    }
                    className="w-full accent-rose-400 cursor-pointer"
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
