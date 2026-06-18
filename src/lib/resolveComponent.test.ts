import { describe, expect, spyOn, test } from 'bun:test';
import { selectComponent } from './resolveComponent';

// Fake "components" (strings) so the pure logic is tested without the Astro runtime.
// The real eight-type registry is exhaustively checked by `astro check` and exercised
// end-to-end by the U5 build.
const registry = {
  homepage: 'HomepageComponent',
  plant: 'PlantComponent',
};
const placeholder = 'PlaceholderComponent';

describe('selectComponent', () => {
  test('returns the mapped component for a known content type (R8)', () => {
    expect(selectComponent(registry, placeholder, 'plant', { strict: true })).toBe(
      'PlantComponent',
    );
    expect(selectComponent(registry, placeholder, 'homepage', { strict: false })).toBe(
      'HomepageComponent',
    );
  });

  test('strict mode throws an error naming the unmapped type (R10 dev/CI + SSR)', () => {
    expect(() => selectComponent(registry, placeholder, 'unknownType', { strict: true })).toThrow(
      'unknownType',
    );
  });

  test('lenient mode returns the placeholder and warns (R10 publish rebuild, AE6)', () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const result = selectComponent(registry, placeholder, 'unknownType', { strict: false });
      expect(result).toBe('PlaceholderComponent');
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]?.[0]).toContain('unknownType');
    } finally {
      warn.mockRestore();
    }
  });
});
