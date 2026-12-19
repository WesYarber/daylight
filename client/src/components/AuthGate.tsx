import React, { useEffect, useState } from 'react';
import { KeyRound, Lock, ShieldCheck, Smartphone } from 'lucide-react';
import { api } from '../api';

interface AuthGateProps {
  deviceId: string;
  deviceLabel: string;
  fullscreen?: boolean;
  areaName?: string;
  onUnlocked: () => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  deviceId,
  deviceLabel,
  fullscreen = false,
  areaName,
  onUnlocked
}) => {
  const [mode, setMode] = useState<'passcode' | 'pair'>('passcode');
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pairData, setPairData] = useState<{ code: string; secret: string; expiresAt: number } | null>(null);
  const [pairStatus, setPairStatus] = useState<'idle' | 'waiting' | 'denied' | 'expired'>('idle');

  const submitPasscode = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!passcode.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.loginAuth({ passcode: passcode.trim(), deviceId, label: deviceLabel });
      setPasscode('');
      onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not verify passcode');
    } finally {
      setBusy(false);
    }
  };

  const startPairing = async () => {
    setMode('pair');
    setError(null);
    setPairStatus('waiting');
    try {
      const req = await api.requestPairingCode({ deviceId, label: deviceLabel });
      setPairData(req);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start pairing');
      setPairStatus('idle');
    }
  };

  useEffect(() => {
    if (mode !== 'pair' || !pairData || pairStatus !== 'waiting') return;
    let active = true;
    const poll = async () => {
      try {
        const res = await api.claimPairingCode({ code: pairData.code, secret: pairData.secret });
        if (!active) return;
        if (res.status === 'approved') {
          onUnlocked();
        } else if (res.status === 'denied') {
          setPairStatus('denied');
        } else if (res.status === 'expired') {
          setPairStatus('expired');
        }
      } catch {
        // retry on next tick
      }
    };
    const t = window.setInterval(poll, 2200);
    return () => {
      active = false;
      window.clearInterval(t);
    };
  }, [mode, pairData, pairStatus, onUnlocked]);

  const formattedCode = pairData
    ? `${pairData.code.slice(0, 3)}-${pairData.code.slice(3)}`
    : '---';

  return (
    <div
      className={
        fullscreen
          ? 'pwa-overlay-fullscreen z-[100] flex items-center justify-center p-6'
          : 'flex-1 flex items-center justify-center p-6 overflow-y-auto'
      }
      style={{ backgroundColor: 'var(--canvas-bg)' }}
    >
      <div
        className="w-full max-w-md rounded-[30px] border p-7 shadow-2xl space-y-5 text-center"
        style={{
          backgroundColor: 'var(--surface-bg)',
          borderColor: 'var(--border-color)'
        }}
      >
        <div
          className="w-14 h-14 rounded-3xl mx-auto flex items-center justify-center"
          style={{ backgroundColor: 'rgba(22, 119, 179, 0.14)', color: 'var(--fab-blue)' }}
        >
          <Lock className="w-7 h-7" />
        </div>

        <div className="space-y-1.5">
          <h2 className="font-editorial text-[26px] leading-tight th-ink">
            {areaName ? `Pair to access ${areaName}` : 'Pair this display'}
          </h2>
          <p className="text-[13px] th-ink-secondary">
            Pair <strong>{deviceLabel}</strong> once and it stays signed in automatically—no repeated logins.
          </p>
        </div>

        {/* Mode Toggle */}
        <div
          className="grid grid-cols-2 gap-1 p-1 rounded-2xl"
          style={{ backgroundColor: 'var(--control-bg)' }}
        >
          <button
            type="button"
            onClick={() => {
              setMode('passcode');
              setError(null);
            }}
            className={`py-2 px-3 rounded-xl text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              mode === 'passcode' ? 'text-white shadow-sm' : 'th-ink-secondary'
            }`}
            style={mode === 'passcode' ? { backgroundColor: 'var(--fab-blue)' } : undefined}
          >
            <KeyRound className="w-3.5 h-3.5" /> Passcode
          </button>
          <button
            type="button"
            onClick={() => (pairData && pairStatus === 'waiting' ? setMode('pair') : startPairing())}
            className={`py-2 px-3 rounded-xl text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              mode === 'pair' ? 'text-white shadow-sm' : 'th-ink-secondary'
            }`}
            style={mode === 'pair' ? { backgroundColor: 'var(--fab-blue)' } : undefined}
          >
            <Smartphone className="w-3.5 h-3.5" /> Approve Code
          </button>
        </div>

        {error && (
          <div className="px-3.5 py-2 rounded-xl bg-rose-500/10 text-rose-500 text-[12.5px] font-medium">
            {error}
          </div>
        )}

        {mode === 'passcode' ? (
          <form onSubmit={submitPasscode} className="space-y-3">
            <input
              type="password"
              value={passcode}
              onChange={(ev) => setPasscode(ev.target.value)}
              placeholder="Enter household passcode"
              autoComplete="current-password"
              className="w-full px-4 py-3 rounded-2xl text-center text-[16px] tracking-widest th-input outline-none focus:ring-2 focus:ring-sky-500/35"
            />
            <button
              type="submit"
              disabled={busy || passcode.trim().length < 4}
              className="w-full py-3 rounded-2xl text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
              style={{ backgroundColor: 'var(--fab-blue)' }}
            >
              <ShieldCheck className="w-4 h-4" />
              {busy ? 'Pairing…' : 'Pair This Display'}
            </button>
          </form>
        ) : (
          <div className="space-y-3 py-1">
            {pairStatus === 'waiting' && pairData ? (
              <>
                <div className="text-[12px] th-ink-muted">
                  Open <strong>Settings → Security</strong> on an already-paired phone or computer and approve:
                </div>
                <div
                  className="py-4 px-5 rounded-2xl border text-[34px] font-bold tracking-[0.2em] tabular-nums th-ink"
                  style={{
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: 'var(--border-color)'
                  }}
                >
                  {formattedCode}
                </div>
                <div className="text-[12px] text-sky-500 font-medium animate-pulse">
                  Waiting for approval…
                </div>
              </>
            ) : pairStatus === 'denied' ? (
              <div className="space-y-3">
                <div className="text-[13px] text-rose-500 font-medium">
                  Pairing request was declined.
                </div>
                <button
                  type="button"
                  onClick={startPairing}
                  className="px-4 py-2 rounded-full text-white text-[13px] font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--fab-blue)' }}
                >
                  Request New Code
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="text-[13px] th-ink-muted">
                  Code expired. Generate a fresh 6-digit code to pair this display.
                </div>
                <button
                  type="button"
                  onClick={startPairing}
                  className="px-4 py-2 rounded-full text-white text-[13px] font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--fab-blue)' }}
                >
                  Get Pairing Code
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
