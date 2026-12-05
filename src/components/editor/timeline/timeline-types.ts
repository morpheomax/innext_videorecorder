import type { EditorTrackId } from '../../../features/editor/types';

export const TIMELINE_LABEL_WIDTH = 168;

export type DropIndicator = {
  trackId: EditorTrackId;
  startTime: number;
  endTime: number;
  duration: number;
  deltaSeconds: number;
  snapped: boolean;
  valid: boolean;
  reason?: string;
};
