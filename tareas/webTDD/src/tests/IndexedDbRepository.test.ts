import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { IndexedDbProjectRepository } from '../infrastructure/IndexedDbProjectRepository'
import { buildContentSlide, buildProject, buildTitleSlide } from './factories/projectFactory'

describe('IndexedDbProjectRepository', () => {
  let factory: IDBFactory
  let databaseName: string
  let repository: IndexedDbProjectRepository
  let databaseSequence = 0

  beforeEach(() => {
    databaseSequence += 1
    factory = new IDBFactory()
    databaseName = `webtdd-test-${databaseSequence}`
    repository = new IndexedDbProjectRepository({
      factory,
      databaseName,
    })
  })

  afterEach(() => {
    repository?.close()
  })

  it('inicializa la base de datos y es idempotente', async () => {
    await expect(repository.init()).resolves.toBeUndefined()
    await expect(repository.init()).resolves.toBeUndefined()
  })

  it('guarda y recupera un proyecto', async () => {
    const project = buildProject()

    await repository.init()
    await repository.saveProject(project)

    await expect(repository.getProject(project.id)).resolves.toEqual(project)
  })

  it('devuelve null cuando el proyecto no existe', async () => {
    await repository.init()

    await expect(repository.getProject('inexistente')).resolves.toBeNull()
  })

  it('lista todos los proyectos guardados', async () => {
    const first = buildProject({ name: 'Primero' })
    const second = buildProject({ name: 'Segundo' })

    await repository.init()
    await repository.saveProject(first)
    await repository.saveProject(second)

    const projects = await repository.listProjects()

    expect(projects).toHaveLength(2)
    expect(projects).toEqual(expect.arrayContaining([first, second]))
  })

  it('actualiza un proyecto existente al volver a guardarlo', async () => {
    const project = buildProject()
    const updated: typeof project = {
      ...project,
      name: 'Proyecto actualizado',
      updatedAt: '2026-02-01T00:00:00.000Z',
    }

    await repository.init()
    await repository.saveProject(project)
    await repository.saveProject(updated)

    await expect(repository.getProject(project.id)).resolves.toEqual(updated)
    await expect(repository.listProjects()).resolves.toHaveLength(1)
  })

  it('elimina un proyecto y no falla si no existe', async () => {
    const project = buildProject()

    await repository.init()
    await repository.saveProject(project)
    await repository.deleteProject(project.id)

    await expect(repository.getProject(project.id)).resolves.toBeNull()
    await expect(
      repository.deleteProject('inexistente'),
    ).resolves.toBeUndefined()
  })

  it('persiste los datos entre instancias del repositorio', async () => {
    const project = buildProject()
    const firstRepository = new IndexedDbProjectRepository({
      factory,
      databaseName,
    })

    await firstRepository.init()
    await firstRepository.saveProject(project)
    firstRepository.close()

    const secondRepository = new IndexedDbProjectRepository({
      factory,
      databaseName,
    })

    await secondRepository.init()
    await expect(secondRepository.getProject(project.id)).resolves.toEqual(
      project,
    )
    secondRepository.close()
  })

  it('abre la base automáticamente al guardar sin init explícito', async () => {
    const project = buildProject()

    await repository.saveProject(project)

    await expect(repository.getProject(project.id)).resolves.toEqual(project)
  })

  it('devuelve una lista vacía sin init explícito', async () => {
    await expect(repository.listProjects()).resolves.toEqual([])
  })

  it('comparte la apertura entre inicializaciones concurrentes', async () => {
    const open = jest.spyOn(factory, 'open')

    await Promise.all([repository.init(), repository.init(), repository.init()])

    expect(open).toHaveBeenCalledTimes(1)
  })

  it('conserva la portada, los tres layouts y su orden', async () => {
    const project = buildProject({
      slides: [
        buildTitleSlide(),
        buildContentSlide(),
        buildContentSlide({ layout: 'image-only', imageUrl: 'https://example.com/slide.png', imageAlt: 'Diagrama' }),
        buildContentSlide({ layout: 'text-and-image', imageUrl: 'https://example.com/photo.png' }),
      ],
    })

    await repository.saveProject(project)
    repository.close()

    await expect(repository.getProject(project.id)).resolves.toEqual(project)
  })

  it('permite reintentar una apertura fallida', async () => {
    jest.spyOn(factory, 'open').mockImplementationOnce(() => {
      throw new DOMException('Acceso denegado', 'SecurityError')
    })

    await expect(repository.init()).rejects.toThrow('Acceso denegado')
    await expect(repository.init()).resolves.toBeUndefined()
  })

  it('propaga el error si la base tiene una versión incompatible', async () => {
    await new Promise<void>((resolve, reject) => {
      const request = factory.open(databaseName, 3)
      request.onsuccess = () => {
        request.result.close()
        resolve()
      }
      request.onerror = () => reject(request.error)
    })

    await expect(repository.init()).rejects.toMatchObject({ name: 'VersionError' })
  })

  it('rechaza una escritura abortada y conserva la versión anterior', async () => {
    const project = buildProject()
    await repository.saveProject(project)
    const put = IDBObjectStore.prototype.put
    jest.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (this: IDBObjectStore, value) {
      const request = put.call(this, value)
      request.onsuccess = () => this.transaction.abort()
      return request
    })

    await expect(repository.saveProject({ ...project, name: 'No guardado' })).rejects.toThrow()
    await expect(repository.getProject(project.id)).resolves.toEqual(project)
  })

  it('rechaza datos no serializables sin sobrescribir el proyecto', async () => {
    const project = buildProject()
    await repository.saveProject(project)
    const invalid = { ...project, callback: () => undefined }

    await expect(repository.saveProject(invalid)).rejects.toMatchObject({ name: 'DataCloneError' })
    await expect(repository.getProject(project.id)).resolves.toEqual(project)
  })

  it('libera la conexión cuando otra instancia actualiza la base', async () => {
    await repository.init()

    await new Promise<void>((resolve, reject) => {
      const request = factory.open(databaseName, 3)
      request.onsuccess = () => {
        request.result.close()
        resolve()
      }
      request.onerror = () => reject(request.error)
    })
  })

  it('guarda, lista y elimina operaciones pendientes', async () => {
    const project = buildProject()
    const operation = { id: project.id, type: 'save' as const, project }

    await repository.putPending(operation)
    await expect(repository.listPending()).resolves.toEqual([operation])

    await repository.deletePending(project.id)
    await expect(repository.listPending()).resolves.toEqual([])
  })

  it('reemplaza la caché con la lista completa del servidor', async () => {
    const first = buildProject({ id: 'first' })
    const second = buildProject({ id: 'second' })

    await repository.saveProject(first)
    await repository.replaceAll([second])

    await expect(repository.listProjects()).resolves.toEqual([second])
  })

  it('conserva los proyectos al migrar de la versión 1', async () => {
    const project = buildProject()

    await new Promise<void>((resolve, reject) => {
      const request = factory.open(databaseName, 1)
      request.onupgradeneeded = () => {
        request.result.createObjectStore('projects', { keyPath: 'id' })
      }
      request.onsuccess = () => {
        const database = request.result
        const transaction = database.transaction('projects', 'readwrite')
        transaction.objectStore('projects').put(project)
        transaction.oncomplete = () => {
          database.close()
          resolve()
        }
        transaction.onerror = () => reject(transaction.error)
      }
      request.onerror = () => reject(request.error)
    })

    await repository.init()
    await expect(repository.getProject(project.id)).resolves.toEqual(project)
    await expect(repository.listPending()).resolves.toEqual([])
  })

  it('aísla los datos entre bases con nombres distintos', async () => {
    const other = new IndexedDbProjectRepository({
      factory,
      databaseName: `${databaseName}-otro`,
    })
    const project = buildProject()

    try {
      await repository.saveProject(project)

      await expect(other.listProjects()).resolves.toEqual([])
      await expect(other.getProject(project.id)).resolves.toBeNull()
    } finally {
      other.close()
    }
  })
})
