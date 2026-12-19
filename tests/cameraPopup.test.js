import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  getCameraPopupHeaderMeta,
  isScryptedLiveCamera,
  resolveCameraLiveWsUrl,
  resolveCameraStreamUrl,
  shouldAcceptDoorbellEvent
} from '../client/src/utils/cameraPopup.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const CLIENT_NODE_MODULES = path.join(ROOT, 'client', 'node_modules');

async function loadDoorbellPopup() {
  const esbuild = await import(pathToFileURL(path.join(CLIENT_NODE_MODULES, 'esbuild/lib/main.js')).href);
  const React = (await import(pathToFileURL(path.join(CLIENT_NODE_MODULES, 'react/index.js')).href)).default;
  const { renderToStaticMarkup } = await import(
    pathToFileURL(path.join(CLIENT_NODE_MODULES, 'react-dom/server.node.js')).href
  );

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daylight-popup-render-'));
  const outfile = path.join(tmpDir, 'DoorbellPopup.mjs');

  try {
    await esbuild.build({
      entryPoints: [path.join(ROOT, 'client/src/components/DoorbellPopup.tsx')],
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
                return {
                  path: pathToFileURL(path.join(CLIENT_NODE_MODULES, 'react/index.js')).href,
                  external: true
                };
              }
              if (args.path === 'react/jsx-runtime') {
                return {
                  path: pathToFileURL(path.join(CLIENT_NODE_MODULES, 'react/jsx-runtime.js')).href,
                  external: true
                };
              }
              if (args.path === 'lucide-react') {
                return {
                  path: pathToFileURL(
                    path.join(CLIENT_NODE_MODULES, 'lucide-react/dist/esm/lucide-react.js')
                  ).href,
                  external: true
                };
              }
              return undefined;
            });
          }
        }
      ]
    });

    const mod = await import(pathToFileURL(outfile).href);
    return {
      DoorbellPopup: mod.DoorbellPopup,
      renderPopup: (props) => renderToStaticMarkup(React.createElement(mod.DoorbellPopup, props)),
      cleanup: () => fs.rmSync(tmpDir, { recursive: true, force: true })
    };
  } catch (err) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    throw err;
  }
}

const SAMPLE_CAMERA = {
  id: 1,
  name: 'Front Porch',
  snapshot_url: 'http://home-server:1984/api/frame.jpeg?src=front_porch',
  stream_url: 'http://home-server:1984/api/stream.m3u8?src=front_porch&mp4',
  webrtc_ws_url: '',
  provider: 'go2rtc',
  sort_order: 1
};

test('getCameraPopupHeaderMeta enables the animated bell only for doorbell rings', () => {
  const ring = getCameraPopupHeaderMeta('ring');
  assert.deepEqual(ring, {
    mode: 'ring',
    badgeLabel: 'Doorbell Ring',
    icon: 'bell',
    animateBell: true
  });
});

test('getCameraPopupHeaderMeta uses a static camera icon without bell animation for Today live views', () => {
  const live = getCameraPopupHeaderMeta('live');
  assert.deepEqual(live, {
    mode: 'live',
    badgeLabel: 'Live View',
    icon: 'video',
    animateBell: false
  });
});

test('getCameraPopupHeaderMeta disables bell animation for motion and any non-ring kind', () => {
  for (const kind of ['motion', '', undefined, 'unknown']) {
    const meta = getCameraPopupHeaderMeta(kind);
    assert.deepEqual(meta, {
      mode: 'motion',
      badgeLabel: 'Motion',
      icon: 'motion',
      animateBell: false
    });
  }
});

test('DoorbellPopup renders animated ringing bell only for ring and omits it for live and motion views', async () => {
  const { renderPopup, cleanup } = await loadDoorbellPopup();
  try {
    const liveHtml = renderPopup({
      camera: SAMPLE_CAMERA,
      kind: 'live',
      autoDismissSec: 0,
      onDismiss: () => {}
    });
    assert.match(liveHtml, /data-popup-kind="live"/);
    assert.match(liveHtml, /data-popup-icon="video"/);
    assert.match(liveHtml, /Live View/);
    assert.doesNotMatch(liveHtml, /data-popup-icon="bell"/);
    assert.doesNotMatch(liveHtml, /animate-bounce/);
    assert.doesNotMatch(liveHtml, /lucide-bell-ring/);

    const ringHtml = renderPopup({
      camera: { ...SAMPLE_CAMERA, name: 'Front Door' },
      kind: 'ring',
      autoDismissSec: 35,
      onDismiss: () => {}
    });
    assert.match(ringHtml, /data-popup-kind="ring"/);
    assert.match(ringHtml, /data-popup-icon="bell"/);
    assert.match(ringHtml, /animate-bounce/);
    assert.match(ringHtml, /lucide-bell-ring/);
    assert.match(ringHtml, /Doorbell Ring/);
    assert.doesNotMatch(ringHtml, /data-popup-icon="video"/);

    const motionHtml = renderPopup({
      camera: { ...SAMPLE_CAMERA, name: 'Front Door' },
      kind: 'motion',
      autoDismissSec: 35,
      onDismiss: () => {}
    });
    assert.match(motionHtml, /data-popup-kind="motion"/);
    assert.match(motionHtml, /data-popup-icon="motion"/);
    assert.match(motionHtml, /Motion/);
    assert.doesNotMatch(motionHtml, /data-popup-icon="bell"/);
    assert.doesNotMatch(motionHtml, /animate-bounce/);
    assert.doesNotMatch(motionHtml, /lucide-bell-ring/);
    assert.match(motionHtml, /pwa-overlay-fullscreen/);
    assert.match(motionHtml, /\/api\/cameras\/1\/snapshot\?open=0/);
  } finally {
    cleanup();
  }
});

test('isScryptedLiveCamera and resolveCameraLiveWsUrl support direct scrypted_id cameras and legacy WS URLs', () => {
  const directRingCam = { id: 9, scrypted_id: '12', webrtc_ws_url: '' };
  assert.equal(isScryptedLiveCamera(directRingCam), true);
  assert.equal(isScryptedLiveCamera({ id: 10, scrypted_id: '', webrtc_ws_url: '' }), false);
  assert.equal(
    resolveCameraLiveWsUrl(directRingCam, {
      protocol: 'http:',
      host: '192.0.2.20:8421',
      hostname: '192.0.2.20'
    }),
    'ws://192.0.2.20:8421/api/cameras/9/live'
  );
  assert.equal(
    resolveCameraLiveWsUrl(directRingCam, {
      protocol: 'https:',
      host: 'calendar.example.com',
      hostname: 'calendar.example.com'
    }),
    'wss://calendar.example.com/api/cameras/9/live'
  );
  assert.equal(resolveCameraLiveWsUrl(directRingCam, null), '/api/cameras/9/live');

  const legacyRingCam = { id: 9, scrypted_id: '', webrtc_ws_url: 'ws://home-server:8420/api/cameras/1/live' };
  assert.equal(isScryptedLiveCamera(legacyRingCam), true);
  assert.equal(resolveCameraLiveWsUrl(legacyRingCam, null), 'ws://home-server:8420/api/cameras/1/live');
  assert.equal(
    resolveCameraLiveWsUrl({ id: 10, scrypted_id: '', webrtc_ws_url: '' }, { protocol: 'http:', host: '192.0.2.20:8421', hostname: '192.0.2.20' }),
    ''
  );
});

test('resolveCameraStreamUrl adapts home-server hostname to active browser host when accessed by IP', () => {
  assert.equal(
    resolveCameraStreamUrl('http://home-server:1984/api/stream.m3u8?src=front_porch&mp4', {
      protocol: 'http:',
      host: '192.0.2.20:8421',
      hostname: '192.0.2.20'
    }),
    'http://192.0.2.20:1984/api/stream.m3u8?src=front_porch&mp4'
  );
  assert.equal(
    resolveCameraStreamUrl('http://home-server:1984/api/stream.m3u8?src=front_porch&mp4', {
      protocol: 'http:',
      host: 'home-server:8421',
      hostname: 'home-server'
    }),
    'http://home-server:1984/api/stream.m3u8?src=front_porch&mp4'
  );
  assert.equal(
    resolveCameraStreamUrl('https://other-host.local/live.m3u8', {
      protocol: 'http:',
      host: '192.0.2.20:8421',
      hostname: '192.0.2.20'
    }),
    'https://other-host.local/live.m3u8'
  );
  assert.equal(resolveCameraStreamUrl('', null), '');
});

test('shouldAcceptDoorbellEvent filters by settings while always allowing test alerts', () => {
  const cam = SAMPLE_CAMERA;
  assert.equal(shouldAcceptDoorbellEvent(null, {}), false);
  assert.equal(shouldAcceptDoorbellEvent({ kind: 'ring' }, {}), false);
  assert.equal(
    shouldAcceptDoorbellEvent({ kind: 'ring', camera: cam }, { doorbellPopupEnabled: 'true' }),
    true
  );
  assert.equal(
    shouldAcceptDoorbellEvent({ kind: 'ring', camera: cam }, { doorbellPopupEnabled: 'false' }),
    false
  );
  assert.equal(
    shouldAcceptDoorbellEvent(
      { kind: 'ring', camera: cam, test: true },
      { doorbellPopupEnabled: 'false' }
    ),
    true
  );
  assert.equal(
    shouldAcceptDoorbellEvent(
      { kind: 'motion', camera: cam },
      { doorbellMotionPopupEnabled: 'true' }
    ),
    true
  );
  assert.equal(
    shouldAcceptDoorbellEvent(
      { kind: 'motion', camera: cam },
      { doorbellMotionPopupEnabled: 'false' }
    ),
    false
  );
  assert.equal(
    shouldAcceptDoorbellEvent(
      { kind: 'motion', camera: cam, test: true },
      { doorbellMotionPopupEnabled: 'false' }
    ),
    true
  );
});
