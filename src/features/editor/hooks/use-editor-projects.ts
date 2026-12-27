import { t } from '../../../i18n';
import { useState } from 'react';
import { studioStorage, type ProjectRecord } from '../../../core/storage/studio-storage';

export function useEditorProjects(onError: (message: string) => void) {
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(null);
  const [savingProject, setSavingProject] = useState(false);

  async function refreshProjects() {
    try {
      setProjects(await studioStorage.listProjects());
    } catch {
      onError(t('No fue posible leer los proyectos guardados.'));
    }
  }

  return {
    projects,
    setProjects,
    currentProjectId,
    setCurrentProjectId,
    savingProject,
    setSavingProject,
    refreshProjects,
  };
}
