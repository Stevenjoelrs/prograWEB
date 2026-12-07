import type { Project } from '../Project'

/**
 * Puerto de exportación de una presentación.
 *
 * `toHtml` es puro para poder probarlo sin DOM; `exportHtml` y `exportPdf`
 * son los efectos que usa la vista.
 */
export interface IProjectExporter {
  toHtml(project: Project): string
  exportHtml(project: Project): void
  exportPdf(project: Project): void
}
