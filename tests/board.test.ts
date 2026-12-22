import { describe, expect, it } from 'vitest';
import { fieldAt, label, points, SECTORS, STEEL, ALL_FIELDS } from '../src/core/board';

const at = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180;
  return label(fieldAt(r * Math.sin(a), -r * Math.cos(a)));
};

describe('Feldberechnung', () => {
  it('erkennt alle 20 Sektoren in allen Ringen', () => {
    SECTORS.forEach((s, i) => {
      expect(at(i * 18, 50)).toBe(`${s}`);
      expect(at(i * 18, 103)).toBe(`T${s}`);
      expect(at(i * 18, 130)).toBe(`${s}`);
      expect(at(i * 18, 166)).toBe(`D${s}`);
      expect(at(i * 18, 171)).toBe('0');
    });
  });
  it('trennt Sektoren genau bei 9 Grad', () => {
    expect(at(8.99, 130)).toBe('20'); expect(at(9.01, 130)).toBe('1');
    expect(at(-8.99, 130)).toBe('20'); expect(at(-9.01, 130)).toBe('5');
  });
  it('trennt die Ringe an den richtigen Radien', () => {
    expect(at(0, 0)).toBe('Bull'); expect(at(77, 6.3)).toBe('Bull');
    expect(at(0, 6.4)).toBe('25'); expect(at(0, 15.8)).toBe('25'); expect(at(0, 16)).toBe('20');
    expect(at(0, 98.9)).toBe('20'); expect(at(0, 99.1)).toBe('T20');
    expect(at(0, 106.9)).toBe('T20'); expect(at(0, 107.1)).toBe('20');
    expect(at(0, 161.9)).toBe('20'); expect(at(0, 162.1)).toBe('D20');
    expect(at(0, 169.9)).toBe('D20'); expect(at(0, STEEL.doubleOut + 0.1)).toBe('0');
  });
  it('kennt 62 Felder mit höchstens 60 Punkten', () => {
    expect(ALL_FIELDS).toHaveLength(62);
    expect(Math.max(...ALL_FIELDS.map(points))).toBe(60);
  });
});
