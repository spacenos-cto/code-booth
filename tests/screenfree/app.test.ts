import { expect, it } from 'vitest';
import app from '../../src/app';
import { mountApp } from '../../src/booth/builtApp';
import { screenFreeCheck } from '../../src/screenfree/screenFreeCheck';

/** The student's app must work without a screen: every control named and keyboard reachable. */
it("screen-free check: the student's app has no ghosts", () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const result = screenFreeCheck(mountApp(container, app).root);
  // The bridge reads this line from the failure message.
  expect(result.ghosts.map((g) => g.what), `GHOSTS ${JSON.stringify(result.ghosts.map((g) => ({ kind: g.kind, what: g.what })))} CONTROLS ${result.controls}`).toEqual([]);
});
