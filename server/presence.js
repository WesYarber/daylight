// Household presence: "is anybody home?"
//
// Signals come from two places:
//   - Home Assistant entities (person.*, device_tracker.* from the HA Companion
//     app's GPS/Wi-Fi tracking, binary_sensor.* such as an occupancy sensor,
//     input_boolean.* that an Apple Home automation flips via HomeKit Bridge).
//   - Direct reports to POST /api/presence/report (e.g. an iPhone Shortcuts
//     "When I leave home" automation calling the URL).
//
// The rule is deliberately fail-safe: the house only counts as away when at
// least one signal is known AND every known signal says away. Missing data,
// an unreachable Home Assistant, or no configured signals all read as "home",
// so a network blip never blacks out a screen somebody is looking at.

export function parseJsonArray(raw) {
  try {
    const v = JSON.parse(raw || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** true = home, false = away, null = unknown */
export function entityIsHome(entity) {
  if (!entity || !entity.available) return null;
  const domain = entity.domain || String(entity.entity_id || '').split('.')[0];
  const state = String(entity.state || '');
  if (domain === 'person' || domain === 'device_tracker') {
    if (state === 'home') return true;
    if (state === 'not_home') return false;
    // Any other named zone ("Work", "School") is somewhere that isn't home.
    return state ? false : null;
  }
  if (domain === 'binary_sensor' || domain === 'input_boolean') {
    if (state === 'on') return true;
    if (state === 'off') return false;
  }
  return null;
}

// "Wake" triggers: a door opening, the front door unlocking, the garage going
// up. They do not decide whether anyone lives here today; they just mean
// somebody is walking in right now, so the screens should already be lit.
export const WAKE_DOMAINS = ['binary_sensor', 'lock', 'cover', 'input_boolean', 'person', 'device_tracker'];

export function isWakeActive(domain, state) {
  const st = String(state || '');
  switch (domain) {
    case 'binary_sensor':
    case 'input_boolean':
      return st === 'on';
    case 'lock':
      return st === 'unlocked' || st === 'unlocking' || st === 'open' || st === 'opening';
    case 'cover':
      return st === 'open' || st === 'opening';
    case 'person':
    case 'device_tracker':
      return st === 'home';
    default:
      return false;
  }
}

/** True only on the edge into an active state, so a door left open does not keep re-waking. */
export function isWakeTransition(entityId, oldState, newState) {
  const domain = String(entityId || '').split('.')[0];
  if (!WAKE_DOMAINS.includes(domain)) return false;
  return isWakeActive(domain, newState) && !isWakeActive(domain, oldState);
}

export function reportIsHome(report) {
  if (!report) return null;
  if (report.state === 'home') return true;
  if (report.state === 'away') return false;
  return null;
}

/**
 * @param {{ enabled: boolean, override: string, signals: {id:string,label:string,home:boolean|null}[], wake?: {until:number,label:string}|null, now?: number }} input
 * @returns {{ status: 'home'|'away'|'unknown'|'disabled', reason: string }}
 */
export function computeHouseholdPresence({ enabled, override, signals, wake = null, now = Date.now() }) {
  if (!enabled) return { status: 'disabled', reason: 'Presence detection is off' };
  if (override === 'home') return { status: 'home', reason: 'Manually set to home' };
  if (override === 'away') return { status: 'away', reason: 'Manually set to away' };
  if (wake && wake.until > now) return { status: 'home', reason: `${wake.label} (just now)` };
  const known = (signals || []).filter((s) => s.home !== null && s.home !== undefined);
  if (known.length === 0) return { status: 'unknown', reason: 'No presence signal is reporting' };
  const homeOnes = known.filter((s) => s.home);
  if (homeOnes.length > 0) {
    return { status: 'home', reason: `${homeOnes.map((s) => s.label).join(', ')} home` };
  }
  return { status: 'away', reason: 'Everyone is away' };
}

/**
 * Holds "away" back until it has been true continuously for delayMs, so
 * someone stepping out to the mailbox (or a phone briefly dropping Wi-Fi)
 * does not black out the screens. A manual away override is immediate.
 */
export function createPresenceTracker({ delayMs = 10 * 60 * 1000, now = () => Date.now() } = {}) {
  let awayCandidateSince = null;
  let last = { away: false, status: 'unknown', reason: '', since: now() };

  return {
    update(result, { immediate = false } = {}) {
      const t = now();
      let away = false;
      if (result.status === 'away') {
        if (awayCandidateSince === null) awayCandidateSince = t;
        away = immediate || t - awayCandidateSince >= delayMs;
      } else {
        awayCandidateSince = null;
      }
      const changed = away !== last.away;
      last = {
        away,
        status: result.status,
        reason: result.reason,
        pendingAwayAt: !away && awayCandidateSince !== null ? awayCandidateSince + delayMs : null,
        since: changed ? t : last.since
      };
      return { ...last, changed };
    },
    current() {
      return { ...last };
    },
    setDelay(ms) {
      if (Number.isFinite(ms) && ms >= 0) delayMs = ms;
    }
  };
}
