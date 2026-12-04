/** Autosave drafts live next to saved projects but never overwrite them. */
export const LEGACY_DRAFT_ID = 'project-autosave-draft';
const DRAFT_PREFIX = 'draft:';

export function draftIdFor(projectId: string | null) {
  return `${DRAFT_PREFIX}${projectId ?? 'unsaved'}`;
}

export function isDraftProject(project: { id: string }) {
  return project.id.startsWith(DRAFT_PREFIX) || project.id === LEGACY_DRAFT_ID;
}
