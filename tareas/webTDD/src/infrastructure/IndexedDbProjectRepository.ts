import type { Project } from '../models/Project'
import type { IProjectRepository } from '../models/ports/IProjectRepository'

export type PendingOperation =
  | { id: string; type: 'save'; project: Project }
  | { id: string; type: 'delete' }

const DATABASE_VERSION = 2

export class IndexedDbProjectRepository implements IProjectRepository {
  private readonly factory: IDBFactory
  /** Nombre visible para que el repositorio sincronizado derive su clave. */
  readonly databaseName: string
  private connection: Promise<IDBDatabase> | null = null

  constructor({
    factory = globalThis.indexedDB,
    databaseName = 'webtdd',
  }: { factory?: IDBFactory; databaseName?: string } = {}) {
    this.factory = factory
    this.databaseName = databaseName
  }

  async init(): Promise<void> {
    await this.open()
  }

  listProjects(): Promise<Project[]> {
    return this.request('projects', 'readonly', store => store.getAll())
  }

  async getProject(id: string): Promise<Project | null> {
    const project = await this.request<Project | undefined>(
      'projects',
      'readonly',
      store => store.get(id),
    )
    return project ?? null
  }

  async saveProject(project: Project): Promise<void> {
    await this.request('projects', 'readwrite', store => store.put(project))
  }

  async deleteProject(id: string): Promise<void> {
    await this.request('projects', 'readwrite', store => store.delete(id))
  }

  /** Sustituye la caché local por la lista completa del servidor. */
  async replaceAll(projects: Project[]): Promise<void> {
    const database = await this.open()

    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('projects', 'readwrite')
      transaction.onabort = () => reject(
        transaction.error ?? new Error('La transacción de IndexedDB fue cancelada'),
      )
      transaction.oncomplete = () => resolve()
      const store = transaction.objectStore('projects')
      store.clear()
      for (const project of projects) store.put(project)
    })
  }

  listPending(): Promise<PendingOperation[]> {
    return this.request('pending', 'readonly', store => store.getAll())
  }

  async putPending(operation: PendingOperation): Promise<void> {
    await this.request('pending', 'readwrite', store => store.put(operation))
  }

  async deletePending(id: string): Promise<void> {
    await this.request('pending', 'readwrite', store => store.delete(id))
  }

  close(): void {
    const connection = this.connection
    this.connection = null
    void connection?.then(database => database.close(), () => {})
  }

  private open(): Promise<IDBDatabase> {
    if (!this.connection) {
      const connection = new Promise<IDBDatabase>((resolve, reject) => {
        if (!this.factory) {
          throw new Error('IndexedDB no está disponible en este navegador')
        }

        const request = this.factory.open(this.databaseName, DATABASE_VERSION)
        request.onupgradeneeded = () => {
          const database = request.result
          if (!database.objectStoreNames.contains('projects')) {
            database.createObjectStore('projects', { keyPath: 'id' })
          }
          if (!database.objectStoreNames.contains('pending')) {
            database.createObjectStore('pending', { keyPath: 'id' })
          }
        }
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const database = request.result
          database.onversionchange = () => {
            database.close()
            if (this.connection === connection) this.connection = null
          }
          resolve(database)
        }
      })

      this.connection = connection
      void connection.catch(() => {
        if (this.connection === connection) this.connection = null
      })
    }

    return this.connection
  }

  private async request<T>(
    storeName: 'projects' | 'pending',
    mode: IDBTransactionMode,
    operation: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const database = await this.open()

    return new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(storeName, mode)
      transaction.onabort = () => reject(
        transaction.error ?? new Error('La transacción de IndexedDB fue cancelada'),
      )
      const request = operation(transaction.objectStore(storeName))
      // Una solicitud exitosa todavía puede terminar en una transacción abortada.
      transaction.oncomplete = () => resolve(request.result)
    })
  }
}
