import { t } from '../../i18n';
/**
 * Portable project files (.srproj): a POSIX tar with `project.json` and `media/<assetId>`.
 *
 * Writing composes Blobs (no copy of the media in memory) and reading slices the file, so
 * multi-GB projects work as long as the disk has room. Tar needs no checksum over the data,
 * unlike zip, so nothing has to be read twice.
 */
import type { ProjectRecord } from './studio-storage';

export const ARCHIVE_EXTENSION = 'srproj';
const FORMAT = 'studio-recorder-project';
const VERSION = 1;
const BLOCK = 512;
/** ustar stores sizes as 11 octal digits. */
const MAX_ENTRY_BYTES = 8 ** 11 - 1;

export interface ArchiveAsset {
  assetId: string;
  name: string;
  mimeType: string;
  blob: Blob;
}

interface Manifest {
  format: typeof FORMAT;
  version: number;
  exportedAt: string;
  project: ProjectRecord;
  assets: Array<{ assetId: string; name: string; mimeType: string; sizeBytes: number; path: string }>;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function writeString(view: Uint8Array, offset: number, length: number, value: string) {
  const bytes = encoder.encode(value);
  view.set(bytes.subarray(0, length), offset);
}

function writeOctal(view: Uint8Array, offset: number, length: number, value: number) {
  writeString(view, offset, length, `${value.toString(8).padStart(length - 1, '0')}\0`);
}

function tarHeader(name: string, size: number) {
  if (size > MAX_ENTRY_BYTES) {
    throw new Error(t('El archivo {name} supera el maximo de 8 GB por medio.', { name }));
  }
  const header = new Uint8Array(BLOCK);
  writeString(header, 0, 100, name);
  writeOctal(header, 100, 8, 0o644);
  writeOctal(header, 108, 8, 0);
  writeOctal(header, 116, 8, 0);
  writeOctal(header, 124, 12, size);
  writeOctal(header, 136, 12, Math.floor(Date.now() / 1000));
  header.fill(0x20, 148, 156); // checksum field counts as spaces while summing
  header[156] = 0x30; // regular file
  writeString(header, 257, 6, 'ustar\0');
  writeString(header, 263, 2, '00');
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  writeString(header, 148, 8, `${checksum.toString(8).padStart(6, '0')}\0 `);
  return header;
}

function padding(size: number) {
  const remainder = size % BLOCK;
  return new Uint8Array(remainder === 0 ? 0 : BLOCK - remainder);
}

export function writeTar(entries: Array<{ name: string; data: Blob }>) {
  const parts: BlobPart[] = [];
  for (const entry of entries) {
    parts.push(tarHeader(entry.name, entry.data.size), entry.data, padding(entry.data.size));
  }
  parts.push(new Uint8Array(BLOCK * 2));
  return new Blob(parts, { type: 'application/x-tar' });
}

function readString(view: Uint8Array, offset: number, length: number) {
  const slice = view.subarray(offset, offset + length);
  const end = slice.indexOf(0);
  return decoder.decode(end === -1 ? slice : slice.subarray(0, end));
}

export async function readTar(archive: Blob) {
  const entries: Array<{ name: string; data: Blob }> = [];
  let offset = 0;
  while (offset + BLOCK <= archive.size) {
    const header = new Uint8Array(await archive.slice(offset, offset + BLOCK).arrayBuffer());
    if (header.every((byte) => byte === 0)) {
      break;
    }
    const name = readString(header, 0, 100);
    const size = parseInt(readString(header, 124, 12).trim() || '0', 8);
    if (!Number.isFinite(size) || size < 0) {
      throw new Error(t('Archivo de proyecto danado.'));
    }
    const type = header[156];
    const dataStart = offset + BLOCK;
    if (type === 0 || type === 0x30) {
      entries.push({ name, data: archive.slice(dataStart, dataStart + size) });
    }
    offset = dataStart + Math.ceil(size / BLOCK) * BLOCK;
  }
  return entries;
}

function extensionFor(mimeType: string) {
  const subtype = mimeType.split('/')[1]?.split(';')[0] ?? 'bin';
  return subtype === 'quicktime' ? 'mov' : subtype === 'mpeg' ? 'mp3' : subtype.replace(/[^a-z0-9]/gi, '') || 'bin';
}

export function buildProjectArchive(project: ProjectRecord, assets: ArchiveAsset[]) {
  const listed = assets.map((asset) => ({
    assetId: asset.assetId,
    name: asset.name,
    mimeType: asset.mimeType,
    sizeBytes: asset.blob.size,
    path: `media/${asset.assetId.replace(/[^a-z0-9-_]/gi, '_')}.${extensionFor(asset.mimeType)}`,
  }));
  const manifest: Manifest = { format: FORMAT, version: VERSION, exportedAt: new Date().toISOString(), project, assets: listed };
  return writeTar([
    { name: 'project.json', data: new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }) },
    ...assets.map((asset, index) => ({ name: listed[index].path, data: asset.blob })),
  ]);
}

export async function parseProjectArchive(archive: Blob): Promise<{ project: ProjectRecord; assets: ArchiveAsset[] }> {
  const entries = await readTar(archive);
  const manifestEntry = entries.find((entry) => entry.name === 'project.json');
  if (!manifestEntry) {
    throw new Error(t('El archivo no es un proyecto de Studio Recorder.'));
  }
  const manifest = JSON.parse(await manifestEntry.data.text()) as Manifest;
  if (manifest.format !== FORMAT || !manifest.project || !Array.isArray(manifest.project.clips)) {
    throw new Error(t('El archivo no es un proyecto de Studio Recorder.'));
  }
  if (manifest.version > VERSION) {
    throw new Error(t('El proyecto fue creado con una version mas nueva de la app.'));
  }
  const byPath = new Map(entries.map((entry) => [entry.name, entry.data]));
  const assets = manifest.assets.flatMap((asset) => {
    const data = byPath.get(asset.path);
    return data ? [{ assetId: asset.assetId, name: asset.name, mimeType: asset.mimeType, blob: new Blob([data], { type: asset.mimeType }) }] : [];
  });
  return { project: manifest.project, assets };
}
