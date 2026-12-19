import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeStandaloneViewportHeight,
  getStatusBarThemeColor
} from '../client/src/utils/pwaViewport.ts';

test('computeStandaloneViewportHeight returns null outside iOS/iPadOS standalone mode', () => {
  assert.equal(
    computeStandaloneViewportHeight({
      isStandalone: false,
      innerWidth: 1024,
      innerHeight: 744,
      screenWidth: 1024,
      screenHeight: 768
    }),
    null
  );
});

test('computeStandaloneViewportHeight compensates for iPadOS standalone bottom-bar shortfall in landscape', () => {
  // iPadOS reports screen as portrait (768x1024) while landscape innerWidth=1024, innerHeight=744 (24px short)
  assert.equal(
    computeStandaloneViewportHeight({
      isStandalone: true,
      innerWidth: 1024,
      innerHeight: 744,
      screenWidth: 768,
      screenHeight: 1024
    }),
    768
  );

  // Landscape screen dimensions (1180x820) with 24px shortfall -> 820
  assert.equal(
    computeStandaloneViewportHeight({
      isStandalone: true,
      innerWidth: 1180,
      innerHeight: 796,
      screenWidth: 1180,
      screenHeight: 820
    }),
    820
  );
});

test('computeStandaloneViewportHeight compensates for iOS standalone shortfall in portrait', () => {
  assert.equal(
    computeStandaloneViewportHeight({
      isStandalone: true,
      innerWidth: 390,
      innerHeight: 797,
      screenWidth: 390,
      screenHeight: 844
    }),
    844
  );
});

test('computeStandaloneViewportHeight does not stretch Split View, keyboards, or already full-height windows', () => {
  // Split View / Stage Manager window in landscape: narrower than full screen with 24px vertical gap
  assert.equal(
    computeStandaloneViewportHeight({
      isStandalone: true,
      innerWidth: 900,
      innerHeight: 744,
      screenWidth: 1024,
      screenHeight: 768
    }),
    744
  );

  // Split View in portrait-aspect pane
  assert.equal(
    computeStandaloneViewportHeight({
      isStandalone: true,
      innerWidth: 678,
      innerHeight: 744,
      screenWidth: 1024,
      screenHeight: 768
    }),
    744
  );

  // On-screen keyboard open: shortfall > 90px
  assert.equal(
    computeStandaloneViewportHeight({
      isStandalone: true,
      innerWidth: 1024,
      innerHeight: 450,
      screenWidth: 1024,
      screenHeight: 768
    }),
    450
  );

  // Already full height: shortfall === 0
  assert.equal(
    computeStandaloneViewportHeight({
      isStandalone: true,
      innerWidth: 1024,
      innerHeight: 768,
      screenWidth: 1024,
      screenHeight: 768
    }),
    768
  );

  // Invalid dimensions
  assert.equal(
    computeStandaloneViewportHeight({
      isStandalone: true,
      innerWidth: 0,
      innerHeight: 768,
      screenWidth: 1024,
      screenHeight: 768
    }),
    null
  );
});

test('getStatusBarThemeColor uses dark backdrop while sleeping and canvas color when awake', () => {
  assert.equal(getStatusBarThemeColor('#ffffff', true), '#0a0a0a');
  assert.equal(getStatusBarThemeColor('#ffffff', false), '#ffffff');
  assert.equal(getStatusBarThemeColor('#111622', false), '#111622');
});
