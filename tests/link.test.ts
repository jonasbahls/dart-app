import { describe, expect, it } from 'vitest';
import { cleanCode, CODE_LENGTH, newCode, showCode } from '../src/services/link';

describe('Kopplungscode', () => {
  it('ist gut lesbar und kommt nach dem Abtippen unverändert zurück', () => {
    const all = Array.from({ length: 200 }, newCode);
    expect(new Set(all).size).toBe(200);
    for (const c of all) {
      expect(c).toMatch(new RegExp(`^[A-HJ-NP-Z2-9]{${CODE_LENGTH}}$`));
      expect(cleanCode(showCode(c).toLowerCase() + ' ')).toBe(c);
    }
  });
});
