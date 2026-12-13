import type { Project } from '../models/Project'
import type { IProjectRepository } from '../models/ports/IProjectRepository'
import type { IndexedDbProjectRepository } from './IndexedDbProjectRepository'
import { isUnauthorized } from './errors'

const MIGRATION_PREFIX = 'webtdd:backend-migration'

interface SyncedProjectRepositoryOptions {
  remote: IProjectRepository
  local: IndexedDbProjectRepository
}

/**
 * Un fallo de red o del servidor (5xx, timeout, límite de peticiones) se
 * puede reintentar. Un 4xx significa que la petición no es válida y
 * reintentarla solo repetiría el mismo error.
 *
 * Se comprueba la forma del error, no una clase concreta, para que el
 * repositorio siga dependiendo solo del puerto y no del adaptador HTTP.
 */
function isRetryable(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('status' in error)) {
    return true
  }

  const status = (error as { status?: unknown }).status
  if (typeof status !== 'number') return true
  return status >= 500 || status === 408 || status === 429
}

/**
 * Un 401 no significa “el servidor no está disponible”: significa que la
 * credencial ya no sirve. Nunca debe resolverse con la caché local ni hacer
 * que se descarten operaciones pendientes; la capa superior cerrará sesión.
 */

/**
 * Conserva el detalle técnico junto al aviso para poder distinguir un fallo
 * de red de uno del servidor sin tener que abrir las herramientas del
 * navegador. También lo deja en la consola.
 */
function syncFailure(message: string, error: unknown): Error {
  console.error(message, error)
  const detail = error instanceof Error ? error.message : String(error)
  return new Error(`${message} (${detail})`)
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
  private readonly migrationKey: string
  private online = false
  private initialization: Promise<void> | null = null

  constructor({ remote, local }: SyncedProjectRepositoryOptions) {
    this.remote = remote
    this.local = local
    // La migración es por base: la caché de un usuario no debe marcar como
    // migrada la de otro.
    this.migrationKey = `${MIGRATION_PREFIX}:${local.databaseName}`
  }

  init(): Promise<void> {
    this.initialization ??= this.initialize()
    return this.initialization
  }

  /** Cierra la conexión con IndexedDB al cerrar sesión. */
  close(): void {
    this.local.close()
  }

  async listProjects(): Promise<Project[]> {
    if (this.online) {
      try {
        const projects = await this.remote.listProjects()
        await this.local.replaceAll(projects)
        return projects
      } catch (error) {
        if (isUnauthorized(error)) throw error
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
      } catch (error) {
        if (isUnauthorized(error)) throw error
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
    const previous = await this.local.getProject(project.id)
    await this.local.saveProject(project)

    try {
      await this.remote.saveProject(project)
      await this.local.deletePending(project.id)
      this.online = true
    } catch (error) {
      if (!isRetryable(error)) {
        await this.rollback(project.id, previous)
        throw error
      }

      await this.local.putPending({ id: project.id, type: 'save', project })
      this.online = false
      throw syncFailure(
        'No se pudo sincronizar con el servidor. Los cambios se guardaron en este dispositivo; vuelve a guardar o reabre la aplicación cuando el servidor esté disponible.',
        error,
      )
    }
  }

  async deleteProject(id: string): Promise<void> {
    const previous = await this.local.getProject(id)
    await this.local.deleteProject(id)

    try {
      await this.remote.deleteProject(id)
      await this.local.deletePending(id)
      this.online = true
    } catch (error) {
      if (!isRetryable(error)) {
        if (previous) await this.rollback(id, previous)
        throw error
      }

      await this.local.putPending({ id, type: 'delete' })
      this.online = false
      throw syncFailure(
        'No se pudo sincronizar la eliminación. Se reintentará al volver a abrir la aplicación.',
        error,
      )
    }
  }

  private async rollback(id: string, previous: Project | null): Promise<void> {
    try {
      if (previous) await this.local.saveProject(previous)
      else await this.local.deleteProject(id)
    } catch {
      // Si la copia local tampoco se puede restaurar, se conserva el cambio;
      // el servidor seguirá siendo la fuente al recargar.
    }
  }

  private async initialize(): Promise<void> {
    await this.local.init()

    try {
      await this.remote.init()
      this.online = true
    } catch (error) {
      if (isUnauthorized(error)) throw error
      console.warn('No se pudo conectar con el servidor; se usará la copia local:', error)
      this.online = false
      return
    }

    // Un proyecto local inválido no debe impedir que el resto se migre ni que
    // la aplicación vuelva a cargar la lista del servidor.
    try {
      await this.migrateIfNeeded()
    } catch (error) {
      if (isUnauthorized(error)) throw error
      console.warn('No se pudo completar la migración de la copia local:', error)
    }

    try {
      await this.flushPending()
    } catch (error) {
      if (isUnauthorized(error)) throw error
      console.warn('No se pudieron reintentar todas las operaciones pendientes:', error)
    }

    try {
      const current = await this.remote.listProjects()
      await this.local.replaceAll(current)
      this.online = true
    } catch (error) {
      if (isUnauthorized(error)) throw error
      console.warn('No se pudo actualizar la copia local desde el servidor:', error)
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
      try {
        await this.remote.saveProject(project)
      } catch (error) {
        // Un fallo de red o de sesión se reintenta en la próxima apertura. Si
        // el servidor rechaza el proyecto (validación), se omite para no
        // bloquear la migración del resto.
        if (isUnauthorized(error) || isRetryable(error)) throw error
        console.warn(`Se omite el proyecto local «${project.id}» en la migración:`, error)
      }
    }
    this.setMigrationState('done')
  }

  private async flushPending(): Promise<void> {
    const pending = await this.local.listPending()
    for (const operation of pending) {
      try {
        if (operation.type === 'save') {
          await this.remote.saveProject(operation.project)
        } else {
          await this.remote.deleteProject(operation.id)
        }
        await this.local.deletePending(operation.id)
      } catch (error) {
        // Un 401 no debe borrar la cola: el usuario puede volver a iniciar
        // sesión y reintentar. Solo se descarta lo que el servidor rechazó
        // por validación (4xx que no sea 401).
        if (isUnauthorized(error) || isRetryable(error)) throw error

        console.warn(
          'Se descarta una operación pendiente rechazada por el servidor:',
          error,
        )
        await this.local.deletePending(operation.id)
      }
    }
  }

  private migrationState(): string | null {
    try {
      return globalThis.localStorage?.getItem(this.migrationKey) ?? null
    } catch {
      return null
    }
  }

  private setMigrationState(value: string): void {
    try {
      globalThis.localStorage?.setItem(this.migrationKey, value)
    } catch {
      // Sin localStorage se repite la migración; los upserts son idempotentes.
    }
  }
}
