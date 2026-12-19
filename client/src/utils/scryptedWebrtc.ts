/**
 * Browser-side Scrypted WebRTC live stream client.
 * Connects over WebSocket to the signaling relay (same-origin `/api/cameras/:id/live`)
 * so Ring cameras stream real live video + optional Listen audio and 2-way Talk
 * directly via RTCPeerConnection.
 */

export interface ScryptedLiveHandle {
  stop: () => void;
  startTalking: () => Promise<boolean>;
  stopTalking: () => void;
  canTalk: () => boolean;
}

interface ScryptedSetup {
  audio?: { direction?: RTCRtpTransceiverDirection };
  video?: { direction?: RTCRtpTransceiverDirection };
  configuration?: { iceServers?: RTCIceServer[] };
}

export function canUseMicrophone(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.isSecureContext) &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

export function openScryptedLive(
  wsUrl: string,
  videoEl: HTMLVideoElement,
  opts: {
    wantTalk?: boolean;
    connectTimeoutMs?: number;
    audioJitterBufferSec?: number;
    onState?: (state: string) => void;
    onError?: (msg: string) => void;
    onTrackReady?: () => void;
    onStream?: (stream: MediaStream) => void;
  } = {}
): ScryptedLiveHandle {
  const onState = opts.onState || (() => {});
  const onError = opts.onError || (() => {});
  const onTrackReady = opts.onTrackReady || (() => {});
  const onStream = opts.onStream || (() => {});
  const connectTimeoutMs = opts.connectTimeoutMs ?? 12000;
  const audioJitterBufferSec = opts.audioJitterBufferSec ?? 0;
  const allowTalk = Boolean(opts.wantTalk) && canUseMicrophone();

  if (typeof RTCPeerConnection === 'undefined' || typeof WebSocket === 'undefined') {
    onError('Live WebRTC video is not supported on this browser');
    return {
      stop: () => {},
      startTalking: async () => {
        throw new Error('WebRTC unavailable');
      },
      stopTalking: () => {},
      canTalk: () => false
    };
  }

  // Ensure muted + inline attributes are set on the DOM element before autoplay,
  // which iPadOS/iOS Safari requires when popping up without a user gesture (e.g. from screensaver).
  videoEl.muted = true;
  videoEl.defaultMuted = true;
  videoEl.playsInline = true;
  videoEl.setAttribute('playsinline', '');
  videoEl.setAttribute('webkit-playsinline', '');

  let pc: RTCPeerConnection | null = null;
  let stream: MediaStream | null = null;
  let audioTx: RTCRtpTransceiver | null = null;
  let micStream: MediaStream | null = null;
  let stopped = false;
  let talking = false;
  let trackReady = false;
  let errorReported = false;

  const reportError = (msg: string) => {
    if (errorReported || stopped) return;
    errorReported = true;
    onError(msg);
  };

  let connectTimer: ReturnType<typeof setTimeout> | null =
    connectTimeoutMs > 0
      ? setTimeout(() => {
          if (!stopped && !trackReady) {
            reportError('Ring live stream timed out');
            stop();
          }
        }, connectTimeoutMs)
      : null;

  const clearConnectTimer = () => {
    if (connectTimer !== null) {
      clearTimeout(connectTimer);
      connectTimer = null;
    }
  };

  onState('connecting');
  const ws = new WebSocket(wsUrl);

  const send = (msg: unknown) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  };

  const reply = (id: unknown, value: unknown, error?: unknown) => {
    send(
      error
        ? { t: 'result', id, error: String(error) }
        : { t: 'result', id, value }
    );
  };

  const releaseMic = () => {
    if (!micStream) return;
    micStream.getTracks().forEach((tr) => {
      try {
        tr.stop();
      } catch {
        // ignore
      }
    });
    micStream = null;
  };

  const ensurePc = (setup: ScryptedSetup | null) => {
    if (pc) return pc;
    const servers = Array.isArray(setup?.configuration?.iceServers)
      ? setup!.configuration!.iceServers
      : [];
    pc = new RTCPeerConnection({ iceServers: servers });
    stream = new MediaStream();

    pc.ontrack = (e) => {
      if (e.track?.kind === 'audio' && e.receiver && audioJitterBufferSec > 0) {
        try {
          const rx = e.receiver as RTCRtpReceiver & {
            playoutDelayHint?: number;
            jitterBufferTarget?: number;
          };
          if ('playoutDelayHint' in rx) rx.playoutDelayHint = audioJitterBufferSec;
          if ('jitterBufferTarget' in rx) rx.jitterBufferTarget = Math.round(audioJitterBufferSec * 1000);
        } catch {
          // optional browser jitter-buffer hint
        }
      }
      const s = e.streams?.[0] || stream!;
      if (s !== stream) stream = s;
      else if (e.track) stream.addTrack(e.track);
      if (videoEl.srcObject !== stream) {
        videoEl.srcObject = stream;
      }
      onStream(stream);
      videoEl.play().catch(() => {});
      const hasVideo =
        e.track?.kind === 'video' || (stream.getVideoTracks && stream.getVideoTracks().length > 0);
      if (hasVideo && !trackReady) {
        trackReady = true;
        clearConnectTimer();
        onTrackReady();
      }
    };

    pc.onicecandidate = (e) => {
      send({ t: 'ice', candidate: e.candidate ? e.candidate.toJSON() : null });
    };

    pc.oniceconnectionstatechange = () => {
      if (!pc) return;
      onState(pc.iceConnectionState);
      if (pc.iceConnectionState === 'failed' || (pc.iceConnectionState === 'closed' && !trackReady)) {
        reportError('WebRTC connection failed');
        stop();
      }
    };

    return pc;
  };

  const handlers: Record<string, (...args: unknown[]) => Promise<unknown>> = {
    getOptions: async () => ({
      requiresOffer: false,
      disableTrickle: false,
      capabilities: { video: {}, audio: {} }
    }),
    createLocalDescription: async (typeArg, setupArg) => {
      const type = typeArg as 'offer' | 'answer';
      const setup = (setupArg || null) as ScryptedSetup | null;
      const conn = ensurePc(setup);

      (['audio', 'video'] as const).forEach((kind) => {
        const spec = setup?.[kind];
        if (!spec) return;
        let dir: RTCRtpTransceiverDirection = spec.direction || 'recvonly';
        if (!allowTalk && (dir === 'sendrecv' || dir === 'sendonly')) {
          dir = dir === 'sendonly' ? 'inactive' : 'recvonly';
        }
        const tx = conn.addTransceiver(kind, { direction: dir });
        if (kind === 'audio' && dir === 'sendrecv') {
          audioTx = tx;
        }
      });

      const desc = type === 'offer' ? await conn.createOffer() : await conn.createAnswer();
      await conn.setLocalDescription(desc);
      return {
        type: conn.localDescription?.type,
        sdp: conn.localDescription?.sdp
      };
    },
    setRemoteDescription: async (descArg) => {
      await ensurePc(null).setRemoteDescription(descArg as RTCSessionDescriptionInit);
    },
    addIceCandidate: async (candArg) => {
      if (!candArg) return;
      await ensurePc(null).addIceCandidate(candArg as RTCIceCandidateInit);
    }
  };

  ws.onmessage = (ev) => {
    let msg: { t?: string; id?: unknown; method?: string; args?: unknown[]; message?: string };
    try {
      msg = JSON.parse(String(ev.data));
    } catch {
      return;
    }
    if (msg.t === 'error') {
      reportError(msg.message || 'Camera hub refused connection');
      stop();
      return;
    }
    if (msg.t === 'ready') {
      onState('signaling');
      return;
    }
    if (msg.t !== 'call' || !msg.method) return;
    const fn = handlers[msg.method];
    if (!fn) {
      reply(msg.id, null, `Unsupported signaling method: ${msg.method}`);
      return;
    }
    Promise.resolve()
      .then(() => fn(...(msg.args || [])))
      .then((val) => reply(msg.id, val === undefined ? null : val))
      .catch((err) => reply(msg.id, null, err?.message || err));
  };

  ws.onerror = () => {
    if (!stopped) reportError('Could not reach Scrypted live relay');
  };

  ws.onclose = () => {
    if (!stopped) {
      if (!trackReady) {
        reportError('Live stream relay closed before video connected');
      }
      stop();
    }
  };

  const stopTalking = () => {
    talking = false;
    if (audioTx?.sender?.replaceTrack) {
      audioTx.sender.replaceTrack(null).catch(() => {});
    }
    releaseMic();
  };

  const startTalking = async () => {
    if (talking) return true;
    if (stopped || !audioTx?.sender?.replaceTrack) {
      throw new Error('Two-way talk is unavailable on this session');
    }
    const ms = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false
    });
    const track = ms.getAudioTracks()[0];
    if (stopped || !track) {
      micStream = ms;
      releaseMic();
      throw new Error('Microphone unavailable');
    }
    micStream = ms;
    await audioTx.sender.replaceTrack(track);
    talking = true;
    return true;
  };

  function stop() {
    if (stopped) return;
    stopped = true;
    talking = false;
    clearConnectTimer();
    releaseMic();
    onState('stopped');
    try {
      send({ t: 'bye' });
    } catch {
      // ignore
    }
    try {
      ws.close();
    } catch {
      // ignore
    }
    if (pc) {
      try {
        pc.close();
      } catch {
        // ignore
      }
      pc = null;
    }
    if (videoEl) {
      videoEl.srcObject = null;
    }
  }

  return {
    stop,
    startTalking,
    stopTalking,
    canTalk: () => !stopped && Boolean(audioTx?.sender?.replaceTrack)
  };
}
