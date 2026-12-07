import type { Project } from '../models/Project'
import type { IProjectRepository } from '../models/ports/IProjectRepository'
import type { IndexedDbProjectRepository } from './IndexedDbProjectRepository'

const MIGRATION_KEY = 'webtdd:backend-migration'

interface SyncedProjectRepositoryOptions {
  remote: IProjectRepository
  local: IndexedDbProjectRepository
}

/**
 * Repositorio offline-first: el servidor es la fuente principal y
 * IndexedDB actúa como caché y cola de operaciones pendientes.
 *
 * - Al iniciar, migra los proyectos que ya existían solo en IndexedDB.
 * - Si el servidor no responde, carga la copia local.
 * - Si un guardado o borrado no se puede sincronizar, queda pendiente y se
 *   reintenta en la siguiente apertura de la aplicación.
 */
export class SyncedProjectRepository implements IProjectRepository {
  private readonly remote: IProjectRepository
  private readonly local: IndexedDbProjectRepository
  private online = false
  private initialization: Promise<void> | null = null

  constructor({ remote, local }: SyncedProjectRepositoryOptions) {
    this.remote = remote
    this.local = local
  }

  init(): Promise<void> {
    this.initialization ??= this.initialize()
    return this.initialization
  }

  async listProjects(): Promise<Project[]> {
    if (this.online) {
      try {
        const projects = await this.remote.listProjects()
        await this.local.replaceAll(projects)
        return projects
      } catch {
        this.online = false
      }
    }
    return this.local.listProjects()
  }

  async getProject(id: string): Promise<Project | null> {
    if (this.online) {
      let project: Project | null
      try {
        project = await this.remote.getProject(id)
      } catch {
        this.online = false
        return this.local.getProject(id)
      }

      if (!project) {
        await this.local.deleteProject(id)
        return null
      }
      await this.local.saveProject(project)
      return project
    }
    return this.local.getProject(id)
  }

  async saveProject(project: Project): Promise<void> {
    await this.local.saveProject(project)

    try {
      await this.remote.saveProject(project)
      await this.local.deletePending(project.id)
      this.online = true
    } catch {
      await this.local.putPending({ id: project.id, type: 'save', project })
      this.online = false
      throw new Error(
        'No se pudo sincronizar con el servidor. Los cambios se guardaron en este dispositivo y se reintentarán al reconectar.',
      )
    }
  }

  async deleteProject(id: string): Promise<void> {
    await this.local.deleteProject(id)

    try {
      await this.remote.deleteProject(id)
      await this.local.deletePending(id)
      this.online = true
    } catch {
      await this.local.putPending({ id, type: 'delete' })
      this.online = false
      throw new Error(
        'No se pudo sincronizar la eliminación. Se reintentará al reconectar.',
      )
    }
  }

  private async initialize(): Promise<void> {
    await this.local.init()

    try {
      await this.remote.init()
      await this.migrateIfNeeded()
      await this.flushPending()
      const current = await this.remote.listProjects()
      await this.local.replaceAll(current)
      this.online = true
    } catch {
      this.online = false
    }
  }

  private async migrateIfNeeded(): Promise<void> {
    const state = this.migrationState()
    if (state === 'done') return

    const localProjects = await this.local.listProjects()
    if (localProjects.length === 0) {
      this.setMigrationState('done')
      return
    }

    const remoteProjects = await this.remote.listProjects()
    if (remoteProjects.length > 0 && state !== 'pending') {
      this.setMigrationState('done')
      return
    }

    this.setMigrationState('pending')
    for (const project of localProjects) {
      await this.remote.saveProject(project)
    }
    this.setMigrationState('done')
  }

  private async flushPending(): Promise<void> {
    const pending = await this.local.listPending()
    for (const operation of pending) {
      if (operation.type === 'save') {
        await this.remote.saveProject(operation.project)
      } else {
        await this.remote.deleteProject(operation.id)
      }
      await this.local.deletePending(operation.id)
    }
  }

  private migrationState(): string | null {
    try {
      return globalThis.localStorage?.getItem(MIGRATION_KEY) ?? null
    } catch {
      return null
    }
  }

  private setMigrationState(value: string): void {
    try {
      globalThis.localStorage?.setItem(MIGRATION_KEY, value)
    } catch {
      // Sin localStorage se repite la migración; los upserts son idempotentes.
    }
  }
}
