import test from 'node:test';
import assert from 'node:assert/strict';
import { createBabyMonitorTracker } from '../server/babyMonitor.js';

test('babyMonitorTracker fires immediately on online and debounces brief offline blips', async () => {
  const events = [];
  const tracker = createBabyMonitorTracker({
    offlineGraceMs: 60,
    onChange: (ev) => events.push(ev)
  });

  tracker.setCameraId(13);
  // Unrelated camera ignored
  tracker.reportOnline(99, true);
  assert.equal(events.length, 0);

  // Camera plugs in -> immediate online event
  tracker.reportOnline(13, true);
  assert.equal(events.length, 1);
  assert.equal(events[0].online, true);
  assert.equal(tracker.status().online, true);

  // Brief Wi-Fi drop followed by recovery within grace period -> stays online!
  tracker.reportOnline(13, false);
  assert.equal(tracker.status().pendingOffline, true);
  await new Promise((r) => setTimeout(r, 20));
  tracker.reportOnline(13, true);
  assert.equal(tracker.status().pendingOffline, false);
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(events.length, 1);
  assert.equal(tracker.status().online, true);

  // Genuine unplug -> fires offline after grace window
  tracker.reportOnline(13, false);
  await new Promise((r) => setTimeout(r, 90));
  assert.equal(events.length, 2);
  assert.equal(events[1].online, false);
  assert.equal(tracker.status().online, false);
  tracker.stop();
});

test('babyMonitor detection: roll filtering & adaptive white-noise cry detection', async () => {
  const { build } = await import('../client/node_modules/esbuild/lib/main.js');
  const res = await build({
    entryPoints: ['client/src/utils/babyMonitorDetection.ts'],
    bundle: true,
    write: false,
    format: 'esm'
  });
  const mod = await import(`data:text/javascript;base64,${Buffer.from(res.outputFiles[0].text).toString('base64')}`);

  // 1. Motion score: identical frames = 0, bright shift > 0
  const a = new Uint8ClampedArray(64 * 48 * 4).fill(40);
  const b = new Uint8ClampedArray(a);
  assert.equal(mod.computeMotionScore(a, b), 0);
  for (let i = 0; i < 400 * 4; i += 4) {
    b[i] = 200;
    b[i + 1] = 200;
    b[i + 2] = 200;
  }
  assert.ok(mod.computeMotionScore(a, b) >= 40);

  // 2. Roll filter: 1s roll only triggers 'stirring', 3.5s sustained movement triggers 'awake'
  const motion = mod.createMotionDetector({ sensitivity: 5, holdSec: 3 });
  assert.equal(motion.update(20, 1000).state, 'stirring');
  assert.equal(motion.update(20, 2000).state, 'stirring');
  assert.equal(motion.update(0, 3500).state, 'stirring');
  assert.equal(motion.update(0, 5000).state, 'calm');

  assert.equal(motion.update(20, 10000).state, 'stirring');
  assert.equal(motion.update(20, 11500).state, 'stirring');
  assert.equal(motion.update(20, 13200).state, 'awake');

  // 3. Spectrum check: flat broadband static scores much lower than tonal cry peaks
  const flatStatic = new Uint8Array(512).fill(110);
  const tonalCry = new Uint8Array(512).fill(20);
  // Put strong tonal harmonics around ~600 Hz and ~1200 Hz (binHz = 48000/1024 = 46.875 Hz)
  tonalCry[13] = 230;
  tonalCry[14] = 210;
  tonalCry[25] = 200;
  const staticSpec = mod.analyzeCrySpectrum(flatStatic, 48000, 1024);
  const crySpec = mod.analyzeCrySpectrum(tonalCry, 48000, 1024);
  assert.ok(crySpec.tonality > staticSpec.tonality + 0.4);

  // 4. Cry detector ignores leading WebRTC silence + steady static, rejects 1-frame glitches,
  //    and catches genuine sustained cry-band spikes
  const cry = mod.createCryDetector({ sensitivity: 6, holdMs: 1500, warmupSamples: 5 });
  // Leading 0s while WebRTC audio connects must NOT lock baseline to 0
  assert.equal(cry.update(0, 0).state, 'quiet');
  assert.equal(cry.update(0, 200).state, 'quiet');
  // Room noise / static starts at 35 -> calibrated during warm-up without false alert
  for (let t = 0; t < 15; t++) {
    const r = cry.update(35, 1000 + t * 200);
    assert.equal(r.state, 'quiet');
  }
  // Single-frame packet click / glitch must NOT trigger sound or crying
  assert.equal(cry.update(75, 5000).state, 'quiet');
  assert.equal(cry.update(35, 5200).state, 'quiet');

  // Sustained spike in cry band (+25 above ambient baseline) -> sound -> crying
  assert.equal(cry.update(65, 10000).state, 'quiet'); // 1st frame
  assert.equal(cry.update(66, 10200).state, 'sound'); // 2nd consecutive frame starts hold timer
  assert.equal(cry.update(68, 11000).state, 'sound');
  assert.equal(cry.update(70, 11800).state, 'crying');
});
