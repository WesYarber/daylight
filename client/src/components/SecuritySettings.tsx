import React, { useCallback, useEffect, useState } from 'react';
import { Check, KeyRound, Lock, MonitorCheck, Shield, ShieldCheck, Smartphone, Trash2, X } from 'lucide-react';
import type { AuthPairingRequest, AuthSessionItem, AuthStatus, DisplayDevice } from '../types';
import { api } from '../api';

const card = {
  backgroundColor: 'var(--surface-subtle)',
  borderColor: 'var(--border-color)'
} as const;

function relTime(sqlTs: string): string {
  const t = Date.parse(sqlTs.replace(' ', 'T') + (sqlTs.includes('Z') ? '' : 'Z'));
  if (!Number.isFinite(t)) return '';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export const SecuritySection: React.FC<{
  deviceId: string;
  deviceLabel: string;
  authStatus: AuthStatus | null;
  onAuthChanged: () => void;
  flash: (msg: string) => void;
}> = ({ deviceId, deviceLabel, authStatus, onAuthChanged, flash }) => {
  const [passcode, setPasscode] = useState('');
  const [scope, setScope] = useState<'sensitive' | 'full'>(authStatus?.scope || 'sensitive');
  const [sessions, setSessions] = useState<AuthSessionItem[]>([]);
  const [pending, setPending] = useState<AuthPairingRequest[]>([]);
  const [devices, setDevices] = useState<DisplayDevice[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authStatus?.scope) setScope(authStatus.scope);
  }, [authStatus?.scope]);

  const loadLists = useCallback(async () => {
    try {
      const [sRes, pRes, dRes] = await Promise.all([
        api.getAuthSessions(),
        api.getPendingPairings(),
        api.getDevices()
      ]);
      setSessions(sRes.sessions || []);
      setPending(pRes.requests || []);
      setDevices(dRes || []);
    } catch {
      // ignore if not authenticated
    }
  }, []);

  useEffect(() => {
    loadLists();
    const t = window.setInterval(loadLists, 5000);
    return () => window.clearInterval(t);
  }, [loadLists]);

  const enabled = Boolean(authStatus?.enabled);
  const hasPasscode = Boolean(authStatus?.hasPasscode);

  const savePasscodeAndEnable = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.saveAuthConfig({
        passcode: passcode.trim() || undefined,
        scope,
        enabled: true,
        deviceId,
        label: deviceLabel,
        trustExisting: true
      });
      setPasscode('');
      onAuthChanged();
      await loadLists();
      const extra =
        res.autoAuthorizedCount && res.autoAuthorizedCount > 0
          ? ` + ${res.autoAuthorizedCount} existing display${res.autoAuthorizedCount === 1 ? '' : 's'} auto-authorized`
          : '';
      flash(`Security enabled & this display paired${extra}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update security');
    } finally {
      setBusy(false);
    }
  };

  const toggleEnabled = async (next: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.saveAuthConfig({
        enabled: next,
        scope,
        passcode: passcode.trim() || undefined,
        deviceId,
        label: deviceLabel,
        trustExisting: true
      });
      if (passcode.trim()) setPasscode('');
      onAuthChanged();
      await loadLists();
      const extra =
        next && res.autoAuthorizedCount && res.autoAuthorizedCount > 0
          ? ` + ${res.autoAuthorizedCount} existing display${res.autoAuthorizedCount === 1 ? '' : 's'} auto-authorized`
          : '';
      flash(next ? `Security enabled & this display paired${extra}` : 'Security disabled');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not toggle security');
    } finally {
      setBusy(false);
    }
  };

  const updateScope = async (nextScope: 'sensitive' | 'full') => {
    setScope(nextScope);
    try {
      await api.saveAuthConfig({ scope: nextScope });
      onAuthChanged();
      flash(
        nextScope === 'full'
          ? 'All tabs now require a paired device'
          : 'Cameras, Smart Home & Settings require a paired device'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update protection scope');
    }
  };

  const approve = async (req: AuthPairingRequest) => {
    await api.approvePairing(req.code, req.label);
    flash(`Approved ${req.label}`);
    loadLists();
  };

  const deny = async (req: AuthPairingRequest) => {
    await api.denyPairing(req.code);
    flash(`Declined ${req.label}`);
    loadLists();
  };

  const revoke = async (s: AuthSessionItem) => {
    if (s.current && !window.confirm('Revoke this device? You will need to pair it again.')) return;
    await api.revokeAuthSession(s.id);
    flash(`Revoked ${s.label}`);
    if (s.current) onAuthChanged();
    loadLists();
  };

  const trustKnownDevice = async (d: DisplayDevice) => {
    try {
      await api.trustDevice(d.id);
      flash(`${d.name} will auto-authorize on next visit`);
      loadLists();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not authorize display');
    }
  };

  const pairedDeviceIds = new Set(sessions.map((s) => s.device_id).filter(Boolean));
  const knownUnpaired = devices.filter((d) => !pairedDeviceIds.has(d.id));

  return (
    <section className="rounded-3xl border p-5 space-y-4" style={card} data-section="security">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {enabled ? (
            <ShieldCheck className="w-5 h-5 text-emerald-500" />
          ) : (
            <Shield className="w-5 h-5 text-slate-400" />
          )}
          <h3 className="font-editorial text-[21px] th-ink">Security &amp; Paired Displays</h3>
        </div>

        <label className="flex items-center gap-2 text-[13px] font-semibold th-ink cursor-pointer">
          <input
            type="checkbox"
            checked={enabled}
            disabled={busy || (!hasPasscode && passcode.trim().length < 4)}
            onChange={(ev) => toggleEnabled(ev.target.checked)}
            className="w-4 h-4 accent-emerald-600"
          />
          {enabled ? 'Protection active' : 'Enable protection'}
        </label>
      </div>

      <p className="text-[12.5px] th-ink-muted -mt-2">
        Protect your garage, smart home controls, cameras and settings from other devices on your Wi-Fi.
        Already-connected iPads, tablets, and computers are automatically authorized when you turn protection on;
        brand-new devices pair once (by passcode or 6-digit approval code) and stay signed in automatically.
      </p>

      {error && (
        <div className="px-3.5 py-2 rounded-xl bg-rose-500/10 text-rose-500 text-[12.5px] font-medium">
          {error}
        </div>
      )}

      {/* Protection Scope */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => updateScope('sensitive')}
          className={`p-3.5 rounded-2xl border text-left cursor-pointer transition-all ${
            scope === 'sensitive' ? 'ring-2 ring-sky-500/60' : ''
          }`}
          style={{
            backgroundColor: 'var(--surface-bg)',
            borderColor: scope === 'sensitive' ? 'var(--fab-blue)' : 'var(--border-color)'
          }}
        >
          <div className="text-[13px] font-semibold th-ink flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-sky-500" />
            Cameras, Smart Home &amp; Settings
          </div>
          <div className="text-[11.5px] th-ink-muted mt-0.5">
            Recommended — protects garage, locks, thermostat, cameras &amp; config while keeping the calendar easy to view.
          </div>
        </button>

        <button
          type="button"
          onClick={() => updateScope('full')}
          className={`p-3.5 rounded-2xl border text-left cursor-pointer transition-all ${
            scope === 'full' ? 'ring-2 ring-sky-500/60' : ''
          }`}
          style={{
            backgroundColor: 'var(--surface-bg)',
            borderColor: scope === 'full' ? 'var(--fab-blue)' : 'var(--border-color)'
          }}
        >
          <div className="text-[13px] font-semibold th-ink flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
            Entire App
          </div>
          <div className="text-[11.5px] th-ink-muted mt-0.5">
            Unpaired devices see only the pairing screen until unlocked with passcode or approved here.
          </div>
        </button>
      </div>

      {/* Passcode Form */}
      <form
        onSubmit={savePasscodeAndEnable}
        className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-end"
      >
        <div>
          <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
            <KeyRound className="w-3.5 h-3.5 inline mr-1" />
            Household Passcode {hasPasscode && <span className="font-normal th-ink-muted">(saved · leave blank to keep)</span>}
          </label>
          <input
            type="password"
            value={passcode}
            onChange={(ev) => setPasscode(ev.target.value)}
            placeholder={hasPasscode ? 'Enter new passcode to change' : 'Create passcode (4+ chars)'}
            autoComplete="new-password"
            className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
          />
        </div>
        <button
          type="submit"
          disabled={busy || (!hasPasscode && passcode.trim().length < 4)}
          className="px-4 py-2 rounded-xl text-white text-[13px] font-semibold cursor-pointer disabled:opacity-45"
          style={{ backgroundColor: 'var(--fab-blue)' }}
        >
          {enabled ? 'Save Passcode' : 'Save & Enable'}
        </button>
      </form>

      {/* Pending Pairing Requests */}
      {pending.length > 0 && (
        <div
          className="pt-3 border-t space-y-2"
          style={{ borderColor: 'var(--border-color)' }}
        >
          <div className="text-[12.5px] font-bold text-amber-500 flex items-center gap-1.5">
            <Smartphone className="w-4 h-4" /> Waiting to pair ({pending.length})
          </div>
          {pending.map((req) => (
            <div
              key={req.code}
              className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl border"
              style={{
                backgroundColor: 'var(--surface-bg)',
                borderColor: 'rgba(245, 158, 11, 0.4)'
              }}
            >
              <div>
                <div className="text-[13.5px] font-semibold th-ink">
                  {req.label}{' '}
                  <span className="ml-1.5 font-mono text-[13px] px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-600">
                    {req.code.slice(0, 3)}-{req.code.slice(3)}
                  </span>
                </div>
                <div className="text-[11px] th-ink-muted">requested {relTime(req.created_at)}</div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => approve(req)}
                  className="px-3 py-1.5 rounded-full text-white text-[12px] font-semibold bg-emerald-500 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" /> Approve
                </button>
                <button
                  type="button"
                  onClick={() => deny(req)}
                  className="px-3 py-1.5 rounded-full text-[12px] font-semibold th-control hover:text-rose-500 inline-flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" /> Decline
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Known displays not yet paired (auto-authorized on next check-in or 1-tap trust) */}
      {knownUnpaired.length > 0 && (
        <div className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--border-color)' }}>
          <div className="text-[12.5px] font-bold th-ink flex items-center gap-1.5">
            <MonitorCheck className="w-4 h-4 text-sky-500" />
            Previously Connected Displays ({knownUnpaired.length})
          </div>
          <div className="space-y-1.5">
            {knownUnpaired.map((d) => (
              <div
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl border"
                style={{
                  backgroundColor: 'var(--surface-bg)',
                  borderColor: d.autoPairPending ? 'rgba(16, 185, 129, 0.35)' : 'var(--border-color)'
                }}
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold th-ink truncate">{d.name}</div>
                  <div className="text-[11px] th-ink-muted">
                    last seen {relTime(d.last_seen)}
                    {!enabled && ' · will auto-authorize when protection is enabled'}
                  </div>
                </div>
                {d.autoPairPending ? (
                  <span className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold bg-emerald-500/15 text-emerald-500 shrink-0">
                    Auto-pairs on next visit
                  </span>
                ) : enabled ? (
                  <button
                    type="button"
                    onClick={() => trustKnownDevice(d)}
                    className="px-3 py-1.5 rounded-full text-white text-[12px] font-semibold cursor-pointer shrink-0"
                    style={{ backgroundColor: 'var(--fab-blue)' }}
                  >
                    Auto-Authorize
                  </button>
                ) : (
                  <span className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold bg-sky-500/10 text-sky-500 shrink-0">
                    Ready
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Active Paired Devices */}
      {sessions.length > 0 && (
        <div className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--border-color)' }}>
          <div className="text-[12.5px] font-bold th-ink">
            Paired Devices ({sessions.length})
          </div>
          <div className="space-y-1.5">
            {sessions.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl border"
                style={{
                  backgroundColor: 'var(--surface-bg)',
                  borderColor: 'var(--border-color)'
                }}
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold th-ink truncate">
                    {s.label}
                    {s.current && (
                      <span className="ml-1.5 text-[11px] font-semibold text-emerald-500">(this device)</span>
                    )}
                  </div>
                  <div className="text-[11px] th-ink-muted">
                    last active {relTime(s.last_used_at)} · paired {relTime(s.created_at)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => revoke(s)}
                  className="px-2.5 py-1.5 rounded-lg text-[12px] font-semibold th-control hover:text-rose-500 inline-flex items-center gap-1 cursor-pointer shrink-0"
                  title="Revoke device access"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Revoke
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
