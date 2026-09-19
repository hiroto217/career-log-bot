/** Anchor id for a project's section in the entry list. Shared so the table
 * of contents and the sections it scrolls to can't drift apart. */
export function projectAnchorId(projectId: number): string {
  return `project-${projectId}`;
}
