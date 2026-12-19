import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  beginCrossfade,
  classifyScreensaverSwipe,
  completeCrossfade,
  createScreensaverState,
  getNextPhotoIndex,
  getPrevPhotoIndex,
  getSteppedPhotoIndex,
  isScreensaverArtOnly,
  resolveScreensaverKeyAction,
  revealCrossfade,
  SCREENSAVER_FADE_MS,
  SWIPE_MIN_DISTANCE_PX
} from '../client/src/utils/screensaverTransition.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const CLIENT_NODE_MODULES = path.join(ROOT, 'client', 'node_modules');

const PHOTOS = [
  { id: 1, filename: 'a.jpg', url: '/screensavers/a.jpg', title: 'Painting A', in_screensaver: true },
  { id: 2, filename: 'b.jpg', url: '/screensavers/b.jpg', title: 'Painting B', in_screensaver: true },
  { id: 3, filename: 'c.jpg', url: '/screensavers/c.jpg', title: 'Painting C', in_screensaver: true }
];

const BASE_SETTINGS = {
  householdName: 'Family Home',
  timeFormat: '12h',
  weatherLocation: 'Austin, TX',
  weatherLat: '30.27',
  weatherLon: '-97.74',
  weatherUnit: 'F',
  theme: 'solar-circadian',
  screensaverIdleMinutes: '5',
  screensaverIntervalSeconds: '15',
  screensaverShowClock: 'true',
  weekStartsOn: '0'
};

test('screensaver crossfade state machine transitions cleanly from base -> incoming hidden -> incoming visible -> promoted base', () => {
  assert.equal(SCREENSAVER_FADE_MS >= 500, true);
  assert.equal(getNextPhotoIndex(0, 1), 0);
  assert.equal(getNextPhotoIndex(0, 3), 1);
  assert.equal(getNextPhotoIndex(2, 3), 0);
  assert.equal(getPrevPhotoIndex(0, 1), 0);
  assert.equal(getPrevPhotoIndex(0, 3), 2);
  assert.equal(getPrevPhotoIndex(2, 3), 1);
  assert.equal(getSteppedPhotoIndex(1, 3, -2), 2);
  assert.equal(getSteppedPhotoIndex(0, 0, 1), 0);

  const empty = createScreensaverState([]);
  assert.equal(empty.basePhoto, null);
  assert.equal(empty.incomingPhoto, null);

  const s0 = createScreensaverState(PHOTOS);
  assert.equal(s0.currentIndex, 0);
  assert.equal(s0.basePhoto?.id, 1);
  assert.equal(s0.incomingPhoto, null);
  assert.equal(s0.incomingVisible, false);

  // Beginning crossfade keeps basePhoto opaque underneath and stages incomingPhoto at opacity 0
  const s1 = beginCrossfade(s0, PHOTOS[1], 1);
  assert.equal(s1.currentIndex, 1);
  assert.equal(s1.basePhoto?.id, 1);
  assert.equal(s1.incomingPhoto?.id, 2);
  assert.equal(s1.incomingVisible, false);

  // Revealing triggers CSS opacity 0 -> 1 on incomingPhoto
  const s2 = revealCrossfade(s1);
  assert.equal(s2.basePhoto?.id, 1);
  assert.equal(s2.incomingPhoto?.id, 2);
  assert.equal(s2.incomingVisible, true);

  // Completing promotes incomingPhoto to basePhoto and clears incoming slot
  const s3 = completeCrossfade(s2);
  assert.equal(s3.currentIndex, 1);
  assert.equal(s3.basePhoto?.id, 2);
  assert.equal(s3.incomingPhoto, null);
  assert.equal(s3.incomingVisible, false);

  // Calling reveal/complete with no incoming photo is a no-op
  assert.deepEqual(revealCrossfade(s3), s3);
  assert.deepEqual(completeCrossfade(s3), s3);

  // Advancing to the same photo does not create a redundant incoming layer
  const same = beginCrossfade(s3, PHOTOS[1], 1);
  assert.equal(same.basePhoto?.id, 2);
  assert.equal(same.incomingPhoto, null);
});

test('classifyScreensaverSwipe distinguishes horizontal swipes from taps and vertical drags', () => {
  assert.equal(SWIPE_MIN_DISTANCE_PX, 48);

  // Swipe left -> forward (+1)
  assert.equal(classifyScreensaverSwipe(-48, 0), 1);
  assert.equal(classifyScreensaverSwipe(-120, 25), 1);
  assert.equal(classifyScreensaverSwipe(-61, 50), 1);

  // Swipe right -> backward (-1)
  assert.equal(classifyScreensaverSwipe(48, 0), -1);
  assert.equal(classifyScreensaverSwipe(110, -20), -1);
  assert.equal(classifyScreensaverSwipe(61, -50), -1);

  // Taps / below threshold -> 0
  assert.equal(classifyScreensaverSwipe(0, 0), 0);
  assert.equal(classifyScreensaverSwipe(-47, 0), 0);
  assert.equal(classifyScreensaverSwipe(47, 0), 0);

  // Vertical or diagonal (not horizontally dominant: |dx| <= |dy| * 1.2) -> 0
  assert.equal(classifyScreensaverSwipe(0, 120), 0);
  assert.equal(classifyScreensaverSwipe(-60, 50), 0);
  assert.equal(classifyScreensaverSwipe(60, -50), 0);
});

test('resolveScreensaverKeyAction and isScreensaverArtOnly handle keyboard and Art Only mode', () => {
  assert.equal(resolveScreensaverKeyAction('ArrowRight'), 'next');
  assert.equal(resolveScreensaverKeyAction('ArrowLeft'), 'prev');
  assert.equal(resolveScreensaverKeyAction('Escape'), 'wake');
  assert.equal(resolveScreensaverKeyAction(' '), 'wake');
  assert.equal(resolveScreensaverKeyAction('ArrowUp'), null);
  assert.equal(resolveScreensaverKeyAction('Enter'), null);

  assert.equal(isScreensaverArtOnly({ screensaverShowClock: 'false' }), true);
  assert.equal(isScreensaverArtOnly({ screensaverShowClock: 'true' }), false);
  assert.equal(isScreensaverArtOnly({}), false);
});

async function bundleComponent(entryRelPath, outName) {
  const esbuild = await import(pathToFileURL(path.join(CLIENT_NODE_MODULES, 'esbuild/lib/main.js')).href);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daylight-ss-render-'));
  const outfile = path.join(tmpDir, outName);

  await esbuild.build({
    entryPoints: [path.join(ROOT, entryRelPath)],
    bundle: true,
    format: 'esm',
    platform: 'node',
    jsx: 'automatic',
    outfile,
    nodePaths: [CLIENT_NODE_MODULES],
    external: ['react', 'react/jsx-runtime', 'react-dom', 'lucide-react'],
    plugins: [
      {
        name: 'resolve-client-deps',
        setup(build) {
          build.onResolve({ filter: /^(react|react\/jsx-runtime|lucide-react)$/ }, (args) => {
            if (args.path === 'react') {
              return { path: pathToFileURL(path.join(CLIENT_NODE_MODULES, 'react/index.js')).href, external: true };
            }
            if (args.path === 'react/jsx-runtime') {
              return {
                path: pathToFileURL(path.join(CLIENT_NODE_MODULES, 'react/jsx-runtime.js')).href,
                external: true
              };
            }
            if (args.path === 'lucide-react') {
              return {
                path: pathToFileURL(path.join(CLIENT_NODE_MODULES, 'lucide-react/dist/esm/lucide-react.js')).href,
                external: true
              };
            }
            return undefined;
          });
        }
      }
    ]
  });

  return { tmpDir, mod: await import(pathToFileURL(outfile).href) };
}

test('SleepScreensaver SSR omits on-screen buttons and wake whisper and respects Art Only setting', async () => {
  const React = (await import(pathToFileURL(path.join(CLIENT_NODE_MODULES, 'react/index.js')).href)).default;
  const { renderToStaticMarkup } = await import(
    pathToFileURL(path.join(CLIENT_NODE_MODULES, 'react-dom/server.node.js')).href
  );

  const { tmpDir, mod } = await bundleComponent('client/src/components/SleepScreensaver.tsx', 'SleepScreensaver.mjs');
  try {
    const { SleepScreensaver } = mod;

    const htmlWithClock = renderToStaticMarkup(
      React.createElement(SleepScreensaver, {
        photos: PHOTOS,
        weather: null,
        settings: { ...BASE_SETTINGS, screensaverShowClock: 'true' },
        onWake: () => {}
      })
    );
    assert.match(htmlWithClock, /pwa-overlay-fullscreen/);
    assert.match(htmlWithClock, /touch-none/);
    assert.match(htmlWithClock, /data-screensaver="active"/);
    assert.match(htmlWithClock, /data-art-only="false"/);
    assert.match(htmlWithClock, /data-screensaver-layer="base"/);
    assert.match(htmlWithClock, /data-photo-id="1"/);
    assert.match(htmlWithClock, /tabular-nums/);
    assert.doesNotMatch(htmlWithClock, /Art Only/);
    assert.doesNotMatch(htmlWithClock, /Show Clock/);
    assert.doesNotMatch(htmlWithClock, /Tap anywhere to wake/);
    assert.doesNotMatch(htmlWithClock, /data-act="screensaver-next"/);
    assert.doesNotMatch(htmlWithClock, /<button\b/);

    const htmlArtOnly = renderToStaticMarkup(
      React.createElement(SleepScreensaver, {
        photos: PHOTOS,
        weather: null,
        settings: { ...BASE_SETTINGS, screensaverShowClock: 'false' },
        onWake: () => {}
      })
    );
    assert.match(htmlArtOnly, /data-art-only="true"/);
    assert.doesNotMatch(htmlArtOnly, /tabular-nums/);
    assert.doesNotMatch(htmlArtOnly, /<button\b/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('SettingsView SSR exposes Art only mode checkbox bound to screensaverShowClock', async () => {
  const React = (await import(pathToFileURL(path.join(CLIENT_NODE_MODULES, 'react/index.js')).href)).default;
  const { renderToStaticMarkup } = await import(
    pathToFileURL(path.join(CLIENT_NODE_MODULES, 'react-dom/server.node.js')).href
  );
  const { resolveTheme } = await import('../client/src/theme.ts');
  const theme = resolveTheme('solar-circadian', 12, 6.75, 18.25);

  const { tmpDir, mod } = await bundleComponent('client/src/components/SettingsView.tsx', 'SettingsView.mjs');
  try {
    const { SettingsView } = mod;

    const makeProps = (screensaverShowClock) => ({
      members: [],
      settings: { ...BASE_SETTINGS, screensaverShowClock },
      weather: null,
      activeTheme: theme,
      hiddenTabs: [],
      onToggleTabVisibility: () => {},
      onChangeColorMode: () => {},
      onToggleSolarTester: () => {},
      onStartCustomizeToday: () => {},
      onSelectTheme: () => {},
      onDataChanged: () => {}
    });

    const htmlClockOn = renderToStaticMarkup(React.createElement(SettingsView, makeProps('true')));
    assert.match(htmlClockOn, /Art only mode/);
    assert.match(htmlClockOn, /data-setting="screensaver-art-only"/);
    assert.doesNotMatch(htmlClockOn, /data-setting="screensaver-art-only"[^>]*checked/);

    const htmlArtOnly = renderToStaticMarkup(React.createElement(SettingsView, makeProps('false')));
    assert.match(htmlArtOnly, /data-setting="screensaver-art-only"[^>]*checked/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
