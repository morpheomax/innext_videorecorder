import { describe, expect, it } from 'vitest';
import { fixWebmDuration, patchWebmDurationHead } from './webm-duration';

function bytes(...parts: Array<number[] | Uint8Array>) {
  return Uint8Array.from(parts.flatMap((part) => Array.from(part)));
}

// Minimal Chrome-like WebM: EBML header, Segment (unknown size), Info, Tracks, Cluster.
function buildWebm({ infoSize8 = false, segmentKnown = false, withDuration = false } = {}) {
  const ebml = bytes([0x1a, 0x45, 0xdf, 0xa3, 0x84], [0x42, 0x82, 0x81, 0x77]); // DocType-ish child
  const timecodeScale = [0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40]; // 1_000_000
  const muxingApp = [0x4d, 0x80, 0x82, 0x43, 0x68];
  const duration = withDuration ? [0x44, 0x89, 0x88, 0, 0, 0, 0, 0, 0, 0, 0] : [];
  const infoData = [...timecodeScale, ...muxingApp, ...duration];
  const infoSize = infoSize8
    ? [0x01, 0, 0, 0, 0, 0, 0, infoData.length]
    : [0x80 | infoData.length];
  const info = bytes([0x15, 0x49, 0xa9, 0x66], infoSize, infoData);
  const tracks = bytes([0x16, 0x54, 0xae, 0x6b, 0x82, 0xaa, 0xbb]);
  const cluster = bytes([0x1f, 0x43, 0xb6, 0x75, 0x82, 0x01, 0x02]);
  const body = bytes(info, tracks, cluster);
  const segmentSize = segmentKnown
    ? [0x01, 0, 0, 0, 0, 0, 0, body.length]
    : [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
  return bytes(ebml, [0x18, 0x53, 0x80, 0x67], segmentSize, body);
}

function readDuration(data: Uint8Array) {
  for (let index = 0; index < data.length - 10; index += 1) {
    if (data[index] === 0x44 && data[index + 1] === 0x89 && data[index + 2] === 0x88) {
      return new DataView(data.buffer, data.byteOffset + index + 3, 8).getFloat64(0);
    }
  }
  return null;
}

describe('patchWebmDurationHead', () => {
  it('inserts a Duration element when missing (1-byte Info size)', () => {
    const input = buildWebm();
    const out = patchWebmDurationHead(input, 12_345);
    expect(out).not.toBeNull();
    expect(out!.length).toBe(input.length + 11);
    expect(readDuration(out!)).toBe(12_345);
    // Tracks and Cluster bytes are preserved after the inserted element.
    expect(Array.from(out!.slice(-7))).toEqual([0x1f, 0x43, 0xb6, 0x75, 0x82, 0x01, 0x02]);
  });

  it('handles 8-byte Info sizes and known Segment sizes', () => {
    const input = buildWebm({ infoSize8: true, segmentKnown: true });
    const out = patchWebmDurationHead(input, 5000)!;
    expect(readDuration(out)).toBe(5000);
    const segmentSizeLastByte = out[ 9 + 4 + 7 ];
    expect(segmentSizeLastByte).toBe(input[9 + 4 + 7] + 11);
  });

  it('overwrites an existing Duration in place', () => {
    const input = buildWebm({ withDuration: true });
    const out = patchWebmDurationHead(input, 777)!;
    expect(out.length).toBe(input.length);
    expect(readDuration(out)).toBe(777);
  });

  it('returns null for non-WebM data', () => {
    expect(patchWebmDurationHead(new Uint8Array([1, 2, 3, 4]), 1000)).toBeNull();
  });
});

describe('fixWebmDuration', () => {
  it('returns a patched blob keeping the type', async () => {
    const blob = new Blob([buildWebm() as BlobPart], { type: 'video/webm' });
    const fixed = await fixWebmDuration(blob, 2000);
    expect(fixed.type).toBe('video/webm');
    expect(readDuration(new Uint8Array(await fixed.arrayBuffer()))).toBe(2000);
  });

  it('leaves non-webm blobs untouched', async () => {
    const blob = new Blob(['x'], { type: 'video/mp4' });
    expect(await fixWebmDuration(blob, 2000)).toBe(blob);
  });
});
