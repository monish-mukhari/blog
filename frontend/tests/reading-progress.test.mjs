import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shouldSaveReadingProgress } from '../src/lib/reading-progress.ts';

test('reading a story saves meaningful milestones and stops writing at completion', () => {
  let confirmed = 0;
  const saves = [];
  for (const progress of [0.02, 0.06, 0.12, 0.14, 0.25, 0.5, 0.91, 0.96, 0.98, 1, 0.99, 1]) {
    if (shouldSaveReadingProgress(confirmed, progress)) {
      confirmed = progress;
      saves.push(progress);
    }
  }
  assert.deepEqual(saves, [0.12, 0.25, 0.5, 0.91, 0.96]);
});

test('resuming or scrolling backward does not overwrite confirmed progress', () => {
  assert.equal(shouldSaveReadingProgress(0.7, 0.2), false);
  assert.equal(shouldSaveReadingProgress(0.96, 0.5), false);
  assert.equal(shouldSaveReadingProgress(0.96, 1), false);
});
