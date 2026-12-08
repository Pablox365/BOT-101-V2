import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

import { findHoleBlobs } from '../tray';

const RAW = '/tmp/claude-0/s/612372088509/scratchpad/tray.rgba';

it.skipIf(!existsSync(RAW))('encuentra los agujeros en la foto real', () => {
  const data = new Uint8ClampedArray(readFileSync(RAW));
  const blobs = findHoleBlobs({ data, width: 640, height: 480 }, 100);
  expect(blobs.length).toBeGreaterThanOrEqual(25);
});
