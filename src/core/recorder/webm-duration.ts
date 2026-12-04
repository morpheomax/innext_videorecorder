/**
 * MediaRecorder writes WebM files without a Duration element, which makes them
 * non-seekable and reports `Infinity` as duration. This module patches the
 * Segment > Info element in the file header only, so the rest of the file can
 * stay on disk (Blob/File slices) and never needs to be loaded in memory.
 */

const ID_EBML = 0x1a45dfa3;
const ID_SEGMENT = 0x18538067;
const ID_INFO = 0x1549a966;
const ID_CLUSTER = 0x1f43b675;
const ID_TIMECODE_SCALE = 0x2ad7b1;
const ID_DURATION = 0x4489;

const HEAD_BYTES = 64 * 1024;

interface Vint {
  value: number;
  length: number;
  unknown: boolean;
}

function readId(bytes: Uint8Array, offset: number): Vint | null {
  const first = bytes[offset];
  if (first === undefined || first === 0) {
    return null;
  }

  const length = Math.clz32(first) - 23;
  if (length < 1 || length > 4 || offset + length > bytes.length) {
    return null;
  }

  let value = 0;
  for (let index = 0; index < length; index += 1) {
    value = value * 256 + bytes[offset + index];
  }

  return { value, length, unknown: false };
}

function readSize(bytes: Uint8Array, offset: number): Vint | null {
  const first = bytes[offset];
  if (first === undefined || first === 0) {
    return null;
  }

  const length = Math.clz32(first) - 23;
  if (length < 1 || length > 8 || offset + length > bytes.length) {
    return null;
  }

  let value = first & (0xff >> length);
  let allOnes = value === 0xff >> length;
  for (let index = 1; index < length; index += 1) {
    const byte = bytes[offset + index];
    value = value * 256 + byte;
    allOnes = allOnes && byte === 0xff;
  }

  return { value, length, unknown: allOnes };
}

function encodeSize(value: number, length: number): Uint8Array | null {
  if (value >= 2 ** (7 * length) - 1) {
    return null;
  }

  const out = new Uint8Array(length);
  let remaining = value;
  for (let index = length - 1; index >= 0; index -= 1) {
    out[index] = remaining % 256;
    remaining = Math.floor(remaining / 256);
  }
  out[0] |= 0x80 >> (length - 1);
  return out;
}

function readUint(bytes: Uint8Array, offset: number, length: number) {
  let value = 0;
  for (let index = 0; index < length; index += 1) {
    value = value * 256 + bytes[offset + index];
  }
  return value;
}

/**
 * Returns a patched copy of `head` with the Duration set, or null when the
 * header can not be understood (the caller should keep the original file).
 */
export function patchWebmDurationHead(head: Uint8Array, durationMs: number): Uint8Array | null {
  if (!(durationMs > 0)) {
    return null;
  }

  const ebml = readId(head, 0);
  if (ebml?.value !== ID_EBML) {
    return null;
  }
  const ebmlSize = readSize(head, ebml.length);
  if (!ebmlSize || ebmlSize.unknown) {
    return null;
  }

  const segmentOffset = ebml.length + ebmlSize.length + ebmlSize.value;
  const segment = readId(head, segmentOffset);
  if (segment?.value !== ID_SEGMENT) {
    return null;
  }
  const segmentSizeOffset = segmentOffset + segment.length;
  const segmentSize = readSize(head, segmentSizeOffset);
  if (!segmentSize) {
    return null;
  }

  let cursor = segmentSizeOffset + segmentSize.length;
  while (cursor < head.length) {
    const id = readId(head, cursor);
    if (!id) {
      return null;
    }
    const sizeOffset = cursor + id.length;
    const size = readSize(head, sizeOffset);
    if (!size) {
      return null;
    }
    const dataStart = sizeOffset + size.length;

    if (id.value === ID_INFO) {
      if (size.unknown || dataStart + size.value > head.length) {
        return null;
      }
      return patchInfo(head, {
        segmentSizeOffset,
        segmentSize,
        infoSizeOffset: sizeOffset,
        infoSize: size,
        infoDataStart: dataStart,
        durationMs,
      });
    }

    if (id.value === ID_CLUSTER || size.unknown) {
      return null;
    }

    cursor = dataStart + size.value;
  }

  return null;
}

function patchInfo(
  head: Uint8Array,
  layout: {
    segmentSizeOffset: number;
    segmentSize: Vint;
    infoSizeOffset: number;
    infoSize: Vint;
    infoDataStart: number;
    durationMs: number;
  },
): Uint8Array | null {
  const infoEnd = layout.infoDataStart + layout.infoSize.value;
  let timecodeScale = 1_000_000;
  let durationField: { offset: number; length: number } | null = null;

  let cursor = layout.infoDataStart;
  while (cursor < infoEnd) {
    const id = readId(head, cursor);
    const size = id ? readSize(head, cursor + id.length) : null;
    if (!id || !size || size.unknown) {
      return null;
    }
    const dataStart = cursor + id.length + size.length;

    if (id.value === ID_TIMECODE_SCALE) {
      timecodeScale = readUint(head, dataStart, size.value) || timecodeScale;
    } else if (id.value === ID_DURATION) {
      durationField = { offset: dataStart, length: size.value };
    }

    cursor = dataStart + size.value;
  }

  const duration = (layout.durationMs * 1_000_000) / timecodeScale;

  if (durationField) {
    const out = head.slice();
    const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
    if (durationField.length === 8) {
      view.setFloat64(durationField.offset, duration);
    } else if (durationField.length === 4) {
      view.setFloat32(durationField.offset, duration);
    } else {
      return null;
    }
    return out;
  }

  // Insert a new Duration element (ID 0x4489, size 8, float64) at the end of Info.
  const element = new Uint8Array(11);
  element[0] = 0x44;
  element[1] = 0x89;
  element[2] = 0x88;
  new DataView(element.buffer).setFloat64(3, duration);

  const newInfoSize = encodeSize(layout.infoSize.value + element.length, layout.infoSize.length);
  if (!newInfoSize) {
    return null;
  }

  let newSegmentSize: Uint8Array | null = null;
  if (!layout.segmentSize.unknown) {
    newSegmentSize = encodeSize(layout.segmentSize.value + element.length, layout.segmentSize.length);
    if (!newSegmentSize) {
      return null;
    }
  }

  const out = new Uint8Array(head.length + element.length);
  out.set(head.subarray(0, infoEnd), 0);
  out.set(newInfoSize, layout.infoSizeOffset);
  if (newSegmentSize) {
    out.set(newSegmentSize, layout.segmentSizeOffset);
  }
  out.set(element, infoEnd);
  out.set(head.subarray(infoEnd), infoEnd + element.length);
  return out;
}

/** Returns a Blob with a seekable duration; falls back to the original Blob. */
export async function fixWebmDuration(blob: Blob, durationMs: number): Promise<Blob> {
  if (!blob.type.includes('webm') || durationMs <= 0) {
    return blob;
  }

  try {
    const headLength = Math.min(blob.size, HEAD_BYTES);
    const head = new Uint8Array(await blob.slice(0, headLength).arrayBuffer());
    const patched = patchWebmDurationHead(head, durationMs);
    if (!patched) {
      return blob;
    }

    return new Blob([patched as BlobPart, blob.slice(headLength)], { type: blob.type });
  } catch {
    return blob;
  }
}
