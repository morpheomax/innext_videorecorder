import { describe, expect, it } from 'vitest';
import { draftIdFor, isDraftProject, LEGACY_DRAFT_ID } from './project-drafts';

describe('project drafts', () => {
  it('builds a draft id per saved project and one for unsaved sessions', () => {
    expect(draftIdFor('project-1')).toBe('draft:project-1');
    expect(draftIdFor(null)).toBe('draft:unsaved');
  });

  it('recognizes drafts, including the legacy autosave id', () => {
    expect(isDraftProject({ id: draftIdFor('x') })).toBe(true);
    expect(isDraftProject({ id: LEGACY_DRAFT_ID })).toBe(true);
    expect(isDraftProject({ id: 'project-1' })).toBe(false);
  });
});
