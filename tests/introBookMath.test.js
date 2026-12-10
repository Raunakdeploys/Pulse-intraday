import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INTRO_PAGES,
  computePageTurnState,
  computeScrollProgress,
  getScrollTopForPage,
} from '../frontend/src/lib/introBookMath.js';

test('INTRO_PAGES covers Cover, all 6 beginner features, and Launch', () => {
  assert.equal(INTRO_PAGES.length, 8);
  const labels = INTRO_PAGES.map((p) => p.shortLabel);
  assert.deepEqual(labels, [
    'Cover',
    '01 Journal',
    '02 Alerts',
    '03 AI Debate',
    '04 Verdict',
    '05 Compare',
    '06 Risk',
    'Launch',
  ]);
  const ids = new Set(INTRO_PAGES.map((p) => p.id));
  for (const requiredAnchor of ['why-pulse', 'nse-data', 'ai-debate', 'verdict']) {
    assert.equal(ids.has(requiredAnchor), true, `Missing nav anchor ${requiredAnchor}`);
  }
});

test('computeScrollProgress clamps bounds and calculates midpoints accurately', () => {
  assert.equal(computeScrollProgress(0, 5000, 800), 0);
  assert.equal(computeScrollProgress(200, 5000, 800), 0);
  assert.equal(computeScrollProgress(-2100, 5000, 800), 0.5);
  assert.equal(computeScrollProgress(-4200, 5000, 800), 1);
  assert.equal(computeScrollProgress(-9999, 5000, 800), 1);
  assert.equal(computeScrollProgress(-100, 800, 800), 0);
});

test('computePageTurnState computes 3D perspective page-flip & horizontal slide', () => {
  const start = computePageTurnState(0, 8, false);
  assert.equal(start.activeIndex, 0);
  assert.equal(start.pages[0].rotateY, 0);
  assert.equal(start.pages[0].translateXPercent, 0);
  assert.equal(start.pages[0].scale, 1);
  assert.equal(start.pages[0].opacity, 1);
  assert.equal(start.pages[0].interactive, true);
  assert.equal(start.pages[1].interactive, false);
  assert.ok(start.pages[1].translateXPercent > 0);
  assert.ok(start.pages[1].rotateY < 0);

  // Midpoint between pages: Page 0 turning left (+rotateY), Page 1 sliding in (-rotateY)
  const mid = computePageTurnState(1 / 14, 8, false);
  assert.equal(mid.floatIndex, 0.5);
  assert.ok(mid.pages[0].translateXPercent < 0);
  assert.ok(mid.pages[0].rotateY > 0);
  assert.equal(mid.pages[0].transformOrigin, 'left center');
  assert.ok(mid.pages[1].translateXPercent > 0);
  assert.ok(mid.pages[1].rotateY < 0);
  assert.equal(mid.pages[1].transformOrigin, 'right center');

  // Reduced motion flattens 3D rotation and scale
  const reduced = computePageTurnState(1 / 14, 8, true);
  assert.equal(reduced.pages[0].rotateY, 0);
  assert.equal(reduced.pages[0].scale, 1);
  assert.equal(reduced.pages[1].rotateY, 0);
});

test('getScrollTopForPage round-trips cleanly with computeScrollProgress', () => {
  const containerDocTop = 0;
  const containerHeight = 6800;
  const stageHeight = 800;

  for (let idx = 0; idx < INTRO_PAGES.length; idx += 1) {
    const scrollY = getScrollTopForPage(
      containerDocTop,
      containerHeight,
      stageHeight,
      idx,
      INTRO_PAGES.length,
    );
    const progress = computeScrollProgress(-scrollY, containerHeight, stageHeight);
    const state = computePageTurnState(progress, INTRO_PAGES.length, false);
    assert.equal(state.activeIndex, idx);
  }
});
