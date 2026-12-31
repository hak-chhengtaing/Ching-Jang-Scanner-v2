import test from 'node:test';
import assert from 'node:assert/strict';
import { translations } from './translations';

function collectKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

test('English and Khmer dictionaries have exact key parity', () => {
  const enKeys = collectKeys(translations.en as unknown as Record<string, unknown>);
  const kmKeys = collectKeys(translations.km as unknown as Record<string, unknown>);
  assert.deepEqual(kmKeys, enKeys);
});

test('No translation value is empty', () => {
  const check = (obj: Record<string, unknown>, lang: string, path = '') => {
    for (const [k, v] of Object.entries(obj)) {
      const p = path ? `${path}.${k}` : k;
      if (v && typeof v === 'object') {
        check(v as Record<string, unknown>, lang, p);
      } else {
        assert.ok(typeof v === 'string' && v.trim().length > 0, `Empty key ${lang}.${p}`);
      }
    }
  };
  check(translations.en as unknown as Record<string, unknown>, 'en');
  check(translations.km as unknown as Record<string, unknown>, 'km');
});
