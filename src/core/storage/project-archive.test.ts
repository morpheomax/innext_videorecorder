import { describe, expect, it } from 'vitest';
import { buildProjectArchive, parseProjectArchive, readTar, writeTar } from './project-archive';
import type { ProjectRecord } from './studio-storage';

const project: ProjectRecord = {
  id: 'project-1',
  name: 'Demo',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  duration: 3,
  clips: [{ id: 'c1', name: 'clip', kind: 'video', trackId: 'video-1', startTime: 0, trimStart: 0, trimEnd: 3, duration: 3, volume: 1, muted: false, assetId: 'asset-a' }],
};

describe('project archive', () => {
  it('round-trips tar entries of any size', async () => {
    const big = new Uint8Array(1300).map((_, index) => index % 251);
    const tar = writeTar([
      { name: 'a.txt', data: new Blob(['hola']) },
      { name: 'b.bin', data: new Blob([big]) },
    ]);
    expect(tar.size % 512).toBe(0);
    const entries = await readTar(tar);
    expect(entries.map((entry) => [entry.name, entry.data.size])).toEqual([
      ['a.txt', 4],
      ['b.bin', 1300],
    ]);
    expect(new Uint8Array(await entries[1].data.arrayBuffer())).toEqual(big);
  });

  it('packs the project and its media', async () => {
    const archive = buildProjectArchive(project, [{ assetId: 'asset-a', name: 'grabacion.webm', mimeType: 'video/webm', blob: new Blob(['video-bytes'], { type: 'video/webm' }) }]);
    const parsed = await parseProjectArchive(archive);
    expect(parsed.project.name).toBe('Demo');
    expect(parsed.assets).toHaveLength(1);
    expect(parsed.assets[0].assetId).toBe('asset-a');
    expect(await parsed.assets[0].blob.text()).toBe('video-bytes');
    expect(parsed.assets[0].blob.type).toBe('video/webm');
  });

  it('rejects files that are not projects', async () => {
    await expect(parseProjectArchive(writeTar([{ name: 'x.txt', data: new Blob(['x']) }]))).rejects.toThrow('no es un proyecto');
  });
});
