import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import type { EditorClip } from '../types';
import { sortClips } from '../model/timeline/timeline-utils';

export function useEditorSelection(clips: EditorClip[]) {
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [selectedClipIds, setSelectedClipIds] = useState<Set<string>>(() => new Set());

  const selectedClip = useMemo(
    () => clips.find((clip) => clip.id === selectedClipId) ?? null,
    [clips, selectedClipId],
  );

  function selectClip(clipId: string, additive = false, range = false) {
    if (range && selectedClipId) {
      const anchor = clips.find((clip) => clip.id === selectedClipId);
      const target = clips.find((clip) => clip.id === clipId);
      if (anchor && target && anchor.trackId === target.trackId) {
        const trackClips = clips
          .filter((clip) => clip.trackId === anchor.trackId)
          .sort(sortClips);
        const anchorIndex = trackClips.findIndex((clip) => clip.id === anchor.id);
        const targetIndex = trackClips.findIndex((clip) => clip.id === target.id);
        const start = Math.min(anchorIndex, targetIndex);
        const end = Math.max(anchorIndex, targetIndex);
        setSelectedClipIds(new Set(trackClips.slice(start, end + 1).map((clip) => clip.id)));
        setSelectedClipId(clipId);
        return;
      }
    }

    if (!additive) {
      setSelectedClipIds(new Set([clipId]));
      setSelectedClipId(clipId);
      return;
    }

    setSelectedClipIds((current) => {
      const next = new Set(current);
      if (next.has(clipId)) {
        next.delete(clipId);
      } else {
        next.add(clipId);
      }
      return next;
    });
    setSelectedClipId(clipId);
  }

  /**
   * Sets the primary clip. A clip outside the current multi-selection replaces it (adding a
   * title or splitting must not leave the previous clips selected for Delete); a clip inside
   * it only becomes the primary one.
   */
  const setPrimaryClipId = useCallback((value: SetStateAction<string | null>) => {
    setSelectedClipId(value);
    if (typeof value === 'string') {
      setSelectedClipIds((current) => (current.has(value) ? current : new Set([value])));
    }
  }, []);

  useEffect(() => {
    const clipIds = new Set(clips.map((clip) => clip.id));
    setSelectedClipIds((current) => {
      if (!selectedClipId) {
        return current.size === 0 ? current : new Set();
      }

      const next = new Set([...current].filter((clipId) => clipIds.has(clipId)));
      if (selectedClipId && clipIds.has(selectedClipId) && !next.has(selectedClipId)) {
        next.add(selectedClipId);
      }
      return next.size === current.size && [...next].every((clipId) => current.has(clipId)) ? current : next;
    });

    if (selectedClipId && !clipIds.has(selectedClipId)) {
      setSelectedClipId(null);
    }
  }, [clips, selectedClipId]);

  return {
    selectedClip,
    selectedClipId,
    selectedClipIds,
    selectClip,
    setSelectedClipId: setPrimaryClipId as Dispatch<SetStateAction<string | null>>,
    setSelectedClipIds,
  };
}
