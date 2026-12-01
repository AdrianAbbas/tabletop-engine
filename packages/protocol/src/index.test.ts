import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION } from './index';

describe('protocol', () => {
  it('has the same version as the Python vision service', () => {
    const py = readFileSync(
      fileURLToPath(
        new URL('../../../services/vision/src/tabletop_vision/__init__.py', import.meta.url),
      ),
      'utf8',
    );
    const match = /^PROTOCOL_VERSION\s*=\s*(\d+)/m.exec(py);
    expect(match, 'PROTOCOL_VERSION not found in tabletop_vision/__init__.py').not.toBeNull();
    expect(Number(match![1])).toBe(PROTOCOL_VERSION);
  });
});
