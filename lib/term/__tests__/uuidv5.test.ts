import { uuidV5, TERM_NAMESPACE } from '../uuidv5';
import { isUuid } from '../../events/uuid';

describe('uuidV5', () => {
  // RFC 4122 test vector
  it('matches the RFC 4122 DNS namespace vector', () => {
    expect(
      uuidV5('www.example.com', '6ba7b810-9dad-11d1-80b4-00c04fd430c8'),
    ).toBe('2ed6657d-e927-568b-95e1-2665a8aea6a2');
  });

  it('result passes isUuid', () => {
    const result = uuidV5('www.example.com', '6ba7b810-9dad-11d1-80b4-00c04fd430c8');
    expect(isUuid(result)).toBe(true);
  });

  it('is deterministic — same input, same output', () => {
    const first = uuidV5('hello', TERM_NAMESPACE);
    const second = uuidV5('hello', TERM_NAMESPACE);
    expect(first).toBe(second);
  });

  it('different names produce different UUIDs', () => {
    const a = uuidV5('plan-a', TERM_NAMESPACE);
    const b = uuidV5('plan-b', TERM_NAMESPACE);
    expect(a).not.toBe(b);
  });

  it('uses TERM_NAMESPACE as default namespace', () => {
    const withDefault = uuidV5('test');
    const withExplicit = uuidV5('test', TERM_NAMESPACE);
    expect(withDefault).toBe(withExplicit);
  });

  it('TERM_NAMESPACE is a valid v4 UUID', () => {
    expect(isUuid(TERM_NAMESPACE)).toBe(true);
    // v4 has '4' as the version nibble
    expect(TERM_NAMESPACE.charAt(14)).toBe('4');
  });

  it('result is a v5 UUID (version nibble is 5)', () => {
    const result = uuidV5('anything', TERM_NAMESPACE);
    expect(result.charAt(14)).toBe('5');
  });

  it('result variant bits are correct (8, 9, a, or b)', () => {
    const result = uuidV5('anything', TERM_NAMESPACE);
    expect(['8', '9', 'a', 'b']).toContain(result.charAt(19));
  });

  it('hashes UTF-8 bytes and multi-block names like a reference SHA-1', () => {
    // Node's crypto is only a test oracle here; the module itself is pure TS.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { createHash } = require('crypto') as typeof import('crypto');
    const reference = (name: string, ns: string): string => {
      const nsBytes = Buffer.from(ns.replace(/-/g, ''), 'hex');
      const h = createHash('sha1').update(nsBytes).update(Buffer.from(name, 'utf8')).digest();
      h[6] = (h[6] & 0x0f) | 0x50;
      h[8] = (h[8] & 0x3f) | 0x80;
      const hex = h.subarray(0, 16).toString('hex');
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    };
    for (const name of ['', 'Kōwhai 🌼 term', 'x'.repeat(200), 'a'.repeat(39), 'a'.repeat(40)]) {
      expect(uuidV5(name, TERM_NAMESPACE)).toBe(reference(name, TERM_NAMESPACE));
    }
  });
});
