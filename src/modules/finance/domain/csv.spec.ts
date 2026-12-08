import { describe, expect, it } from 'vitest';
import { csvCell, minorToDecimal, toCsv } from './csv.js';

describe('csv', () => {
  it('quotes separators, quotes and line breaks', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(42)).toBe('42');
  });

  it('neutralises text a spreadsheet would run as a formula', () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell('@cmd')).toBe("'@cmd");
    expect(csvCell(-5)).toBe('-5');
  });

  it('starts with a byte-order mark and ends rows with CRLF', () => {
    const csv = toCsv(['Name', 'Amount'], [['علی', '10.00']]);
    expect(csv.startsWith('﻿Name,Amount\r\n')).toBe(true);
    expect(csv.endsWith('علی,10.00\r\n')).toBe(true);
  });

  it('formats minor units', () => {
    expect(minorToDecimal(150050)).toBe('1500.50');
    expect(minorToDecimal(5)).toBe('0.05');
    expect(minorToDecimal(-1200)).toBe('-12.00');
    expect(minorToDecimal(0)).toBe('0.00');
  });
});
