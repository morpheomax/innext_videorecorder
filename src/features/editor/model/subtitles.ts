/** SubRip (.srt) and WebVTT (.vtt) parsing and writing. */

export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

const TIMESTAMP = /(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/;

function parseTimestamp(value: string) {
  const match = TIMESTAMP.exec(value.trim());
  if (!match) {
    return null;
  }
  const [, hours = '0', minutes, seconds, fraction] = match;
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds) + Number(fraction.padEnd(3, '0')) / 1000;
}

/** Removes formatting tags (<i>, <b>, <c.class>, {\an8}) but keeps line breaks. */
function cleanText(text: string) {
  return text
    .replace(/<[^>]+>/g, '')
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

/** Parses SRT or VTT content. Invalid blocks are skipped. */
export function parseSubtitles(content: string): SubtitleCue[] {
  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block.split('\n').filter((line) => line.trim() !== '');
    const timingIndex = lines.findIndex((line) => line.includes('-->'));
    if (timingIndex === -1) {
      continue;
    }
    const [startPart, endPart] = lines[timingIndex].split('-->');
    const start = parseTimestamp(startPart);
    // VTT cue settings may follow the end time ("00:01.000 align:start").
    const end = parseTimestamp(endPart.trim().split(/\s+/)[0] ?? '');
    const text = cleanText(lines.slice(timingIndex + 1).join('\n'));
    if (start === null || end === null || end <= start || !text) {
      continue;
    }
    cues.push({ start, end, text });
  }

  return cues.sort((a, b) => a.start - b.start);
}

function pad(value: number, length = 2) {
  return Math.floor(value).toString().padStart(length, '0');
}

export function formatTimestamp(seconds: number, separator: ',' | '.') {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(totalMs / 3_600_000);
  const minutes = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${pad(hours)}:${pad(minutes)}:${pad(secs)}${separator}${pad(ms, 3)}`;
}

export function toSrt(cues: SubtitleCue[]) {
  return (
    cues
      .map((cue, index) => `${index + 1}\n${formatTimestamp(cue.start, ',')} --> ${formatTimestamp(cue.end, ',')}\n${cue.text}`)
      .join('\n\n') + '\n'
  );
}

export function toVtt(cues: SubtitleCue[]) {
  return `WEBVTT\n\n${cues.map((cue) => `${formatTimestamp(cue.start, '.')} --> ${formatTimestamp(cue.end, '.')}\n${cue.text}`).join('\n\n')}\n`;
}
