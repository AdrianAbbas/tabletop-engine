import { describe, expect, it } from 'vitest';
import { PIXI_VERSION } from './index';

describe('renderer', () => {
  it('builds against PixiJS v8', () => {
    expect(PIXI_VERSION.split('.')[0]).toBe('8');
  });
});
