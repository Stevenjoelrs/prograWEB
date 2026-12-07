import { IDBFactory } from 'fake-indexeddb'
import { IndexedDbProjectRepository } from '../infrastructure/IndexedDbProjectRepository'
import { SyncedProjectRepository } from '../infrastructure/SyncedProjectRepository'
import { buildProject } from './factories/projectFactory'
import { InMemoryProjectRepository } from './fakes/InMemoryProjectRepository'

describe('SyncedProjectRepository', () => {
  const locals: IndexedDbProjectRepository[] = []
  let sequence = 0

  function createLocal() {
    sequence += 1
    const local = new IndexedDbProjectRepository({
      factory: new IDBFactory(),
      databaseName: `webtdd-sync-${sequence}`,
    })
    locals.push(local)
    return local
  }

  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    locals.splice(0).forEach(local => local.close())
  })

  it('migra al servidor los proyectos que solo existían en IndexedDB', async () => {
    const local = createLocal()
    const remote = new InMemoryProjectRepository()
    const project = buildProject({ name: 'Proyecto local' })
    await local.saveProject(project)

    const repository = new SyncedProjectRepository({ local, remote })
    await repository.init()

    await expect(remote.getProject(project.id)).resolves.toEqual(project)
    await expect(repository.listProjects()).resolves.toEqual([project])
  })

  it('usa el servidor como fuente cuando ya tiene proyectos', async () => {
    const local = createLocal()
    const remote = new InMemoryProjectRepository()
    const remoteProject = buildProject({ id: 'remote', name: 'Del servidor' })
    const localProject = buildProject({ id: 'local', name: 'Solo local' })
    remote.seed(remoteProject)
    await local.saveProject(localProject)

    const repository = new SyncedProjectRepository({ local, remote })
    await repository.init()

    await expect(repository.listProjects()).resolves.toEqual([remoteProject])
    await expect(local.getProject(localProject.id)).resolves.toBeNull()
  })

  it('carga la copia local si el servidor no está disponible', async () => {
    const local = createLocal()
    const remote = new InMemoryProjectRepository()
    const project = buildProject()
    await local.saveProject(project)
    remote.initError = new Error('Sin conexión')

    const repository = new SyncedProjectRepository({ local, remote })
    await expect(repository.init()).resolves.toBeUndefined()

    await expect(repository.listProjects()).resolves.toEqual([project])
  })

  it('guarda localmente y reintenta la sincronización al reabrir', async () => {
    const local = createLocal()
    const remote = new InMemoryProjectRepository()
    const repository = new SyncedProjectRepository({ local, remote })
    await repository.init()

    const project = buildProject({ name: 'Guardado sin red' })
    remote.saveError = new Error('Sin conexión')

    await expect(repository.saveProject(project)).rejects.toThrow(
      'No se pudo sincronizar con el servidor',
    )
    await expect(local.getProject(project.id)).resolves.toEqual(project)
    await expect(local.listPending()).resolves.toEqual([
      { id: project.id, type: 'save', project },
    ])

    remote.saveError = null
    const reopened = new SyncedProjectRepository({ local, remote })
    await reopened.init()

    await expect(remote.getProject(project.id)).resolves.toEqual(project)
    await expect(local.listPending()).resolves.toEqual([])
  })

  it('elimina localmente y reintenta el borrado al reabrir', async () => {
    const local = createLocal()
    const remote = new InMemoryProjectRepository()
    const project = buildProject()
    remote.seed(project)

    const repository = new SyncedProjectRepository({ local, remote })
    await repository.init()
    await expect(local.getProject(project.id)).resolves.toEqual(project)

    remote.deleteError = new Error('Sin conexión')
    await expect(repository.deleteProject(project.id)).rejects.toThrow(
      'No se pudo sincronizar la eliminación',
    )
    await expect(local.getProject(project.id)).resolves.toBeNull()
    await expect(local.listPending()).resolves.toEqual([
      { id: project.id, type: 'delete' },
    ])

    remote.deleteError = null
    const reopened = new SyncedProjectRepository({ local, remote })
    await reopened.init()

    await expect(remote.getProject(project.id)).resolves.toBeNull()
    await expect(local.listPending()).resolves.toEqual([])
  })

  it('vuelve a la caché si el listado remoto falla después de iniciar', async () => {
    const local = createLocal()
    const remote = new InMemoryProjectRepository()
    const project = buildProject()
    remote.seed(project)

    const repository = new SyncedProjectRepository({ local, remote })
    await repository.init()
    remote.listError = new Error('Sin conexión')

    await expect(repository.listProjects()).resolves.toEqual([project])
  })

  it('recupera un proyecto local si la API falla al consultarlo', async () => {
    const local = createLocal()
    const remote = new InMemoryProjectRepository()
    const project = buildProject()
    await local.saveProject(project)

    const repository = new SyncedProjectRepository({ local, remote })
    await repository.init()
    remote.listError = new Error('Sin conexión')
    jest.spyOn(remote, 'getProject').mockRejectedValueOnce(new Error('Sin conexión'))

    await expect(repository.getProject(project.id)).resolves.toEqual(project)
  })

  it('descarta la copia local si el servidor ya no tiene el proyecto', async () => {
    const local = createLocal()
    const remote = new InMemoryProjectRepository()
    const project = buildProject()
    remote.seed(project)

    const repository = new SyncedProjectRepository({ local, remote })
    await repository.init()
    await remote.deleteProject(project.id)

    await expect(repository.getProject(project.id)).resolves.toBeNull()
    await expect(local.getProject(project.id)).resolves.toBeNull()
  })
})
