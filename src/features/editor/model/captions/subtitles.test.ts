import { describe, expect, it } from 'vitest';
import { parseSubtitles, toSrt, toVtt } from './subtitles';

const SRT = `1
00:00:01,000 --> 00:00:03,500
Hola <i>mundo</i>

2
00:00:04,250 --> 00:00:06,000
Segunda linea
con salto
`;

const VTT = `WEBVTT

NOTE comentario

intro
00:01.000 --> 00:02.500 align:start position:10%
{\\an8}Primero

00:00:03.000 --> 00:00:04.000
<c.yellow>Segundo</c>
`;

describe('subtitles', () => {
  it('parses SRT with tags and multi-line cues', () => {
    expect(parseSubtitles(SRT)).toEqual([
      { start: 1, end: 3.5, text: 'Hola mundo' },
      { start: 4.25, end: 6, text: 'Segunda linea\ncon salto' },
    ]);
  });

  it('parses VTT with identifiers, settings and short timestamps', () => {
    expect(parseSubtitles(VTT)).toEqual([
      { start: 1, end: 2.5, text: 'Primero' },
      { start: 3, end: 4, text: 'Segundo' },
    ]);
  });

  it('skips broken cues and handles CRLF', () => {
    expect(parseSubtitles('1\r\n00:00:05,000 --> 00:00:02,000\r\nmal\r\n\r\n2\r\n00:00:01,000 --> 00:00:02,000\r\nbien\r\n')).toEqual([{ start: 1, end: 2, text: 'bien' }]);
  });

  it('writes SRT and VTT that parse back', () => {
    const cues = [
      { start: 0.5, end: 2, text: 'Uno' },
      { start: 3661.25, end: 3662, text: 'Dos' },
    ];
    expect(toSrt(cues)).toContain('00:00:00,500 --> 00:00:02,000');
    expect(toVtt(cues).startsWith('WEBVTT')).toBe(true);
    expect(parseSubtitles(toSrt(cues))).toEqual(cues);
    expect(parseSubtitles(toVtt(cues))).toEqual(cues);
  });
});
