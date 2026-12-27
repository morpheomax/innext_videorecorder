import { clipDuration, clipSpeed, sortClips } from '../editor/model/timeline/timeline-utils';
import type { EditorClip, EditorTrackDefinition } from '../editor/types';

/**
 * Timeline interchange: the project as FCPXML 1.10 (DaVinci Resolve, Final Cut Pro, Premiere via
 * import) and as a CMX 3600 EDL (main video track only). Media is referenced by file name next to
 * the XML, so the other program asks to relink; generated clips (motion graphics, adjustment
 * layers) have no media and are listed as skipped, and effects, keyframes and color stay behind.
 */

export interface InterchangeProject {
  name: string;
  fps: number;
  width: number;
  height: number;
  clips: EditorClip[];
  /** Listed top first, like the editor. */
  tracks: EditorTrackDefinition[];
}

export interface InterchangeMedia {
  /** File name the XML points to (unique in the export). */
  fileName: string;
  clip: EditorClip;
}

export interface InterchangeResult {
  content: string;
  media: InterchangeMedia[];
  /** Clips that could not be carried over, by reason. */
  skipped: { generated: number; reversed: number; offMainTrack: number };
}

const xml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Whole frames, as an FCPXML rational time ("45/30s"). */
const frames = (seconds: number, fps: number) => Math.max(0, Math.round(seconds * fps));
const rational = (count: number, fps: number) => (count === 0 ? '0s' : `${count}/${fps}s`);

/** A file name for each media source (asset, blob or name), with an extension and no clashes. */
function mediaFiles(clips: EditorClip[]) {
  const byKey = new Map<string, string>();
  const used = new Set<string>();
  const media: InterchangeMedia[] = [];
  const keyOf = (clip: EditorClip) => clip.assetId ?? clip.url ?? `${clip.kind}:${clip.name}`;
  for (const clip of clips) {
    const key = keyOf(clip);
    if (byKey.has(key)) {
      continue;
    }
    const fallback = clip.kind === 'audio' ? 'wav' : clip.kind === 'image' ? 'png' : 'webm';
    const typed = clip.blob?.type.split(';')[0].split('/')[1]?.replace('x-matroska', 'mkv').replace('mpeg', clip.kind === 'audio' ? 'mp3' : 'mpg');
    const base = (clip.name || 'media').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'media';
    let fileName = /\.[a-z0-9]{2,4}$/i.test(base) ? base : `${base}.${typed || fallback}`;
    for (let index = 2; used.has(fileName.toLowerCase()); index += 1) {
      fileName = fileName.replace(/(\.[^.]+)?$/, (ext) => `-${index}${ext}`);
    }
    used.add(fileName.toLowerCase());
    byKey.set(key, fileName);
    media.push({ fileName, clip });
  }
  return { media, fileOf: (clip: EditorClip) => byKey.get(keyOf(clip))! };
}

const isMedia = (clip: EditorClip) => clip.kind === 'video' || clip.kind === 'audio' || clip.kind === 'image';

function volumeDb(clip: EditorClip) {
  if (clip.muted || clip.volume <= 0) {
    return -96;
  }
  return Math.round((20 * Math.log10(clip.volume) + (clip.audio?.gainDb ?? 0)) * 10) / 10;
}

/** FCPXML 1.10: every clip connected to one gap that spans the sequence, one lane per track. */
export function toFcpxml(project: InterchangeProject): InterchangeResult {
  const { fps } = project;
  const sorted = [...project.clips].sort(sortClips);
  const reversed = sorted.filter((clip) => clip.reversed && isMedia(clip)).length;
  const usable = sorted.filter((clip) => (isMedia(clip) && !clip.reversed) || (clip.kind === 'text' && clip.text));
  const generated = sorted.filter((clip) => clip.kind === 'motion' || clip.kind === 'adjustment').length;
  const { media, fileOf } = mediaFiles(usable.filter(isMedia));
  const end = Math.max(1, ...sorted.map((clip) => frames(clip.startTime + clipDuration(clip), fps)));

  // Lanes: visual tracks above the main video track get +1, +2...; audio tracks -1, -2...
  const visual = project.tracks.filter((track) => track.kind !== 'audio');
  const audio = project.tracks.filter((track) => track.kind === 'audio');
  const lane = new Map<string, number>();
  visual.forEach((track, index) => lane.set(track.id, visual.length - index));
  audio.forEach((track, index) => lane.set(track.id, -(index + 1)));

  const assetIds = new Map<string, string>();
  const resources = [`    <format id="r1" name="StudioRecorder${project.height}p${fps}" frameDuration="1/${fps}s" width="${project.width}" height="${project.height}"/>`];
  media.forEach((entry, index) => {
    const id = `r${index + 2}`;
    assetIds.set(entry.fileName, id);
    const source = entry.clip;
    const length = source.kind === 'image' ? 0 : frames(source.duration, fps);
    resources.push(
      `    <asset id="${id}" name="${xml(entry.fileName)}" start="0s" duration="${rational(length, fps)}" hasVideo="${source.kind === 'audio' ? 0 : 1}" hasAudio="${source.kind === 'video' || source.kind === 'audio' ? 1 : 0}"${source.kind === 'audio' ? '' : ' format="r1"'}>`,
      `      <media-rep kind="original-media" src="./${encodeURI(entry.fileName)}"/>`,
      '    </asset>',
    );
  });
  const titleEffect = 'r999';
  if (usable.some((clip) => clip.kind === 'text')) {
    resources.push(`    <effect id="${titleEffect}" name="Basic Title" uid=".../Titles.localized/Bumper:Opener.localized/Basic Title.localized/Basic Title.moti"/>`);
  }

  const connected = usable.map((clip, index) => {
    const offset = rational(frames(clip.startTime, fps), fps);
    const length = Math.max(1, frames(clipDuration(clip), fps));
    const duration = rational(length, fps);
    const laneAttr = ` lane="${lane.get(clip.trackId) ?? 1}"`;
    const name = xml(clip.name || clip.text || 'Clip');
    if (clip.kind === 'text') {
      const text = xml(clip.text ?? '');
      return [
        `            <title ref="${titleEffect}"${laneAttr} offset="${offset}" duration="${duration}" name="${name}">`,
        `              <text><text-style ref="ts${index}">${text}</text-style></text>`,
        `              <text-style-def id="ts${index}"><text-style font="Helvetica" fontSize="${Math.round(clip.fontSize ?? 64)}" fontColor="1 1 1 1" alignment="center"/></text-style-def>`,
        '            </title>',
      ].join('\n');
    }
    const ref = assetIds.get(fileOf(clip))!;
    const start = rational(clip.kind === 'image' ? 0 : frames(clip.trimStart, fps), fps);
    const lines = [`            <asset-clip ref="${ref}"${laneAttr} offset="${offset}" start="${start}" duration="${duration}" name="${name}"${clip.kind === 'audio' ? ' audioRole="dialogue"' : ''}>`];
    const speed = clipSpeed(clip);
    if (Math.abs(speed - 1) > 1e-3 && clip.kind !== 'image') {
      lines.push(
        '              <timeMap>',
        `                <timept time="0s" value="${start}" interp="linear"/>`,
        `                <timept time="${duration}" value="${rational(frames(clip.trimEnd, fps), fps)}" interp="linear"/>`,
        '              </timeMap>',
      );
    }
    if (clip.kind !== 'image') {
      const db = volumeDb(clip);
      if (db !== 0) {
        lines.push(`              <adjust-volume amount="${db}dB"/>`);
      }
    }
    lines.push('            </asset-clip>');
    return lines.join('\n');
  });

  const total = rational(end, fps);
  const content = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE fcpxml>',
    '<fcpxml version="1.10">',
    '  <resources>',
    ...resources,
    '  </resources>',
    '  <library>',
    '    <event name="Studio Recorder">',
    `      <project name="${xml(project.name || 'Studio Recorder')}">`,
    `        <sequence format="r1" duration="${total}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k">`,
    '          <spine>',
    `          <gap name="Timeline" offset="0s" start="0s" duration="${total}">`,
    ...connected,
    '          </gap>',
    '          </spine>',
    '        </sequence>',
    '      </project>',
    '    </event>',
    '  </library>',
    '</fcpxml>',
    '',
  ].join('\n');
  return { content, media, skipped: { generated, reversed, offMainTrack: 0 } };
}

/** HH:MM:SS:FF at `fps` (non-drop frame). */
export function edlTimecode(count: number, fps: number) {
  const base = Math.round(fps);
  const ff = count % base;
  const totalSeconds = Math.floor(count / base);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(Math.floor(totalSeconds / 3600))}:${pad(Math.floor(totalSeconds / 60) % 60)}:${pad(totalSeconds % 60)}:${pad(ff)}`;
}

/** CMX 3600 EDL of the main video track (video-1), with source names and speed changes. */
export function toEdl(project: InterchangeProject): InterchangeResult {
  const { fps } = project;
  const main = project.tracks.find((track) => track.id === 'video-1') ?? project.tracks.filter((track) => track.kind === 'video').at(-1);
  const sorted = [...project.clips].sort(sortClips);
  const onMain = sorted.filter((clip) => clip.trackId === main?.id && (clip.kind === 'video' || clip.kind === 'image') && !clip.reversed);
  const { media, fileOf } = mediaFiles(onMain);
  const lines = [`TITLE: ${(project.name || 'Studio Recorder').replace(/[\r\n]+/g, ' ').slice(0, 60)}`, 'FCM: NON-DROP FRAME', ''];
  onMain.forEach((clip, index) => {
    const number = String(index + 1).padStart(3, '0');
    const sourceIn = clip.kind === 'image' ? 0 : frames(clip.trimStart, fps);
    const length = Math.max(1, frames(clipDuration(clip), fps));
    const sourceOut = clip.kind === 'image' ? length : frames(clip.trimEnd, fps);
    const recordIn = frames(clip.startTime, fps);
    lines.push(`${number}  AX       V     C        ${edlTimecode(sourceIn, fps)} ${edlTimecode(sourceOut, fps)} ${edlTimecode(recordIn, fps)} ${edlTimecode(recordIn + length, fps)}`);
    const speed = clipSpeed(clip);
    if (Math.abs(speed - 1) > 1e-3 && clip.kind !== 'image') {
      lines.push(`M2   AX       ${(speed * fps).toFixed(1).padStart(5, '0')}    ${edlTimecode(sourceIn, fps)}`);
    }
    lines.push(`* FROM CLIP NAME: ${fileOf(clip)}`, '');
  });
  const visual = sorted.filter((clip) => clip.kind !== 'audio');
  return {
    content: `${lines.join('\n')}\n`,
    media,
    skipped: {
      generated: sorted.filter((clip) => clip.kind === 'motion' || clip.kind === 'adjustment').length,
      reversed: sorted.filter((clip) => clip.reversed && isMedia(clip)).length,
      offMainTrack: visual.filter((clip) => clip.trackId !== main?.id && clip.kind !== 'motion' && clip.kind !== 'adjustment').length,
    },
  };
}
