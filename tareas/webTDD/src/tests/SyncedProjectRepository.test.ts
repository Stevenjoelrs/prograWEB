import { IDBFactory } from 'fake-indexeddb'
import { HttpError } from '../infrastructure/HttpProjectRepository'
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

  it('migra el resto aunque el servidor rechace un proyecto local', async () => {
    const local = createLocal()
    const remote = new InMemoryProjectRepository()
    const valid = buildProject({ id: 'valid', name: 'Válido' })
    const invalid = buildProject({ id: 'invalid', name: 'Inválido' })
    await local.saveProject(valid)
    await local.saveProject(invalid)
    const originalSave = remote.saveProject.bind(remote)
    jest.spyOn(remote, 'saveProject').mockImplementation(async project => {
      if (project.id === invalid.id) {
        throw new HttpError('El proyecto no es válido', 400)
      }
      await originalSave(project)
    })
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})

    const repository = new SyncedProjectRepository({ local, remote })
    await repository.init()

    await expect(remote.getProject(valid.id)).resolves.toEqual(valid)
    await expect(remote.getProject(invalid.id)).resolves.toBeNull()
    // El servidor es la fuente: al recargar la lista, el proyecto rechazado
    // desaparece de la caché en lugar de quedar bloqueando la sincronización.
    await expect(local.getProject(invalid.id)).resolves.toBeNull()
    expect(localStorage.getItem(`webtdd:backend-migration:${local.databaseName}`)).toBe('done')
    warn.mockRestore()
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
    const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {})

    const error = await repository.saveProject(project).catch(reason => reason)
    expect(error.message).toContain('No se pudo sincronizar con el servidor')
    expect(error.message).toContain('(Sin conexión)')
    errorLog.mockRestore()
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

  it('propaga un error de validación sin encolarlo ni ensuciar la caché', async () => {
    const local = createLocal()
    const remote = new InMemoryProjectRepository()
    const repository = new SyncedProjectRepository({ local, remote })
    await repository.init()
    const project = buildProject()
    remote.saveError = new HttpError('El campo name es obligatorio', 400)

    await expect(repository.saveProject(project)).rejects.toThrow(
      'El campo name es obligatorio',
    )
    await expect(local.getProject(project.id)).resolves.toBeNull()
    await expect(local.listPending()).resolves.toEqual([])
  })

  it('restaura la copia local si el servidor rechaza el borrado', async () => {
    const local = createLocal()
    const remote = new InMemoryProjectRepository()
    const project = buildProject()
    remote.seed(project)

    const repository = new SyncedProjectRepository({ local, remote })
    await repository.init()
    remote.deleteError = new HttpError('No autorizado', 403)

    await expect(repository.deleteProject(project.id)).rejects.toThrow('No autorizado')
    await expect(local.getProject(project.id)).resolves.toEqual(project)
    await expect(local.listPending()).resolves.toEqual([])
  })

  it('descarta una operación pendiente rechazada al reabrir', async () => {
    const local = createLocal()
    const remote = new InMemoryProjectRepository()
    const project = buildProject()
    await local.saveProject(project)
    await local.putPending({ id: project.id, type: 'save', project })
    localStorage.setItem(`webtdd:backend-migration:${local.databaseName}`, 'done')
    remote.saveError = new HttpError('Proyecto inválido', 400)
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})

    const repository = new SyncedProjectRepository({ local, remote })
    await repository.init()

    await expect(local.listPending()).resolves.toEqual([])
    warn.mockRestore()
  })

  it('no usa la caché local si el listado remoto responde 401', async () => {
    const local = createLocal()
    const remote = new InMemoryProjectRepository()
    const project = buildProject()
    await local.saveProject(project)

    const repository = new SyncedProjectRepository({ local, remote })
    await repository.init()
    remote.listError = new HttpError('Falta el token de autenticación', 401)

    await expect(repository.listProjects()).rejects.toMatchObject({
      message: 'Falta el token de autenticación',
      status: 401,
    })
  })

  it('no devuelve la copia local si el proyecto remoto responde 401', async () => {
    const local = createLocal()
    const remote = new InMemoryProjectRepository()
    const project = buildProject()
    await local.saveProject(project)

    const repository = new SyncedProjectRepository({ local, remote })
    await repository.init()
    jest.spyOn(remote, 'getProject').mockRejectedValueOnce(
      new HttpError('Token inválido o expirado', 401),
    )

    await expect(repository.getProject(project.id)).rejects.toMatchObject({
      status: 401,
    })
  })

  it('propaga un 401 al actualizar la lista inicial', async () => {
    const local = createLocal()
    const remote = new InMemoryProjectRepository()
    remote.listError = new HttpError('Token inválido o expirado', 401)

    const repository = new SyncedProjectRepository({ local, remote })

    await expect(repository.init()).rejects.toMatchObject({ status: 401 })
  })

  it('no migra ni marca la migración si el servidor responde 401', async () => {
    const local = createLocal()
    const remote = new InMemoryProjectRepository()
    await local.saveProject(buildProject({ id: 'local-401' }))
    remote.listError = new HttpError('Falta el token de autenticación', 401)
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})

    const repository = new SyncedProjectRepository({ local, remote })

    await expect(repository.init()).rejects.toMatchObject({ status: 401 })
    expect(localStorage.getItem(`webtdd:backend-migration:${local.databaseName}`)).not.toBe('done')
    warn.mockRestore()
  })

  it('conserva las operaciones pendientes si el servidor responde 401', async () => {
    const local = createLocal()
    const remote = new InMemoryProjectRepository()
    const project = buildProject()
    await local.saveProject(project)
    await local.putPending({ id: project.id, type: 'save', project })
    localStorage.setItem(`webtdd:backend-migration:${local.databaseName}`, 'done')
    remote.saveError = new HttpError('Falta el token de autenticación', 401)
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})

    const repository = new SyncedProjectRepository({ local, remote })

    await expect(repository.init()).rejects.toMatchObject({ status: 401 })
    await expect(local.listPending()).resolves.toEqual([
      { id: project.id, type: 'save', project },
    ])
    warn.mockRestore()
  })

  it('revierte el guardado y no encola si el servidor responde 401', async () => {
    const local = createLocal()
    const remote = new InMemoryProjectRepository()
    const repository = new SyncedProjectRepository({ local, remote })
    await repository.init()
    const project = buildProject()
    remote.saveError = new HttpError('Falta el token de autenticación', 401)

    await expect(repository.saveProject(project)).rejects.toMatchObject({
      status: 401,
    })
    await expect(local.getProject(project.id)).resolves.toBeNull()
    await expect(local.listPending()).resolves.toEqual([])
  })

  it('revierte el borrado y no encola si el servidor responde 401', async () => {
    const local = createLocal()
    const remote = new InMemoryProjectRepository()
    const project = buildProject()
    remote.seed(project)

    const repository = new SyncedProjectRepository({ local, remote })
    await repository.init()
    remote.deleteError = new HttpError('Falta el token de autenticación', 401)

    await expect(repository.deleteProject(project.id)).rejects.toMatchObject({
      status: 401,
    })
    await expect(local.getProject(project.id)).resolves.toEqual(project)
    await expect(local.listPending()).resolves.toEqual([])
  })

  it('cierra la base local al cerrar el repositorio', () => {
    const local = createLocal()
    const remote = new InMemoryProjectRepository()
    const close = jest.spyOn(local, 'close')
    const repository = new SyncedProjectRepository({ local, remote })

    repository.close()

    expect(close).toHaveBeenCalledTimes(1)
  })
})
