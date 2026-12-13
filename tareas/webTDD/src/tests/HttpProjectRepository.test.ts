import { HttpError, HttpProjectRepository } from '../infrastructure/HttpProjectRepository'
import { buildContentSlide, buildProject } from './factories/projectFactory'

function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response
}

function createRepository(fetchImpl: jest.Mock, token: string | null = null) {
  return new HttpProjectRepository({
    baseUrl: 'http://api.test/api',
    fetchImpl: fetchImpl as unknown as typeof fetch,
    tokenProvider: () => token,
  })
}

describe('HttpProjectRepository', () => {
  it('inicializa comprobando la salud de la API', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response({ ok: true }))
    const repository = createRepository(fetchImpl)

    await expect(repository.init()).resolves.toBeUndefined()

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://api.test/api/health',
      expect.objectContaining({
        headers: expect.objectContaining({ accept: 'application/json' }),
      }),
    )
  })

  it('invoca fetch con el contexto global para evitar Illegal invocation en Safari', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response({ projects: [] }))
    const repository = createRepository(fetchImpl)

    await repository.listProjects()

    expect(fetchImpl.mock.instances[0]).toBe(globalThis)
  })

  it('lista los proyectos que devuelve la API', async () => {
    const projects = [buildProject(), buildProject()]
    const fetchImpl = jest.fn().mockResolvedValue(response({ projects }))
    const repository = createRepository(fetchImpl)

    await expect(repository.listProjects()).resolves.toEqual(projects)
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://api.test/api/projects',
      expect.any(Object),
    )
  })

  it('devuelve null cuando el proyecto no existe', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response({ error: 'Proyecto no encontrado' }, 404))
    const repository = createRepository(fetchImpl)

    await expect(repository.getProject('inexistente')).resolves.toBeNull()
  })

  it('recupera un proyecto y codifica su id en la URL', async () => {
    const project = buildProject({ id: 'proyecto con espacio' })
    const fetchImpl = jest.fn().mockResolvedValue(response(project))
    const repository = createRepository(fetchImpl)

    await expect(repository.getProject(project.id)).resolves.toEqual(project)
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://api.test/api/projects/proyecto%20con%20espacio',
      expect.any(Object),
    )
  })

  it('guarda con PUT el proyecto completo', async () => {
    const project = buildProject({
      slides: [buildContentSlide({ layout: 'text-and-image', imageUrl: 'https://example.com/a.png' })],
    })
    const fetchImpl = jest.fn().mockResolvedValue(response(project))
    const repository = createRepository(fetchImpl)

    await expect(repository.saveProject(project)).resolves.toBeUndefined()

    expect(fetchImpl).toHaveBeenCalledWith(
      `http://api.test/api/projects/${project.id}`,
      expect.objectContaining({
        method: 'PUT',
        headers: expect.objectContaining({ 'content-type': 'application/json' }),
        body: JSON.stringify(project),
      }),
    )
  })

  it('elimina con DELETE y acepta una respuesta 204', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response(null, 204))
    const repository = createRepository(fetchImpl)

    await expect(repository.deleteProject('project-1')).resolves.toBeUndefined()

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://api.test/api/projects/project-1',
      expect.objectContaining({ method: 'DELETE' }),
    )
  })

  it('propaga el mensaje de error de la API', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      response({ error: 'El proyecto es demasiado grande' }, 413),
    )
    const repository = createRepository(fetchImpl)

    await expect(repository.saveProject(buildProject())).rejects.toThrow(
      'El proyecto es demasiado grande',
    )
  })

  it('expone el código HTTP de la respuesta de error', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      response({ error: 'El campo name es obligatorio' }, 400),
    )
    const repository = createRepository(fetchImpl)

    const error = await repository.saveProject(buildProject()).catch(reason => reason)

    expect(error).toBeInstanceOf(HttpError)
    expect(error).toMatchObject({
      status: 400,
      message: 'El campo name es obligatorio',
    })
  })

  it('usa el código HTTP si la respuesta de error no es JSON', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: false,
      status: 502,
      json: async () => { throw new Error('Sin JSON') },
    } as unknown as Response)
    const repository = createRepository(fetchImpl)

    await expect(repository.listProjects()).rejects.toThrow('Error 502')
  })

  it('envía el token en listar, obtener, guardar y eliminar', async () => {
    const project = buildProject()
    const fetchImpl = jest.fn()
      .mockResolvedValueOnce(response({ projects: [project] }))
      .mockResolvedValueOnce(response(project))
      .mockResolvedValueOnce(response(project))
      .mockResolvedValueOnce(response(null, 204))
    const repository = createRepository(fetchImpl, 'token-123')

    await repository.listProjects()
    await repository.getProject(project.id)
    await repository.saveProject(project)
    await repository.deleteProject(project.id)

    for (const [, init] of fetchImpl.mock.calls) {
      expect(init).toEqual(expect.objectContaining({
        headers: expect.objectContaining({
          authorization: 'Bearer token-123',
        }),
      }))
    }
  })

  it('no envía Authorization cuando no hay token', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response({ projects: [] }))
    const repository = createRepository(fetchImpl)

    await repository.listProjects()

    const [, init] = fetchImpl.mock.calls[0]
    expect(init.headers).not.toHaveProperty('authorization')
  })

  it('propaga un 401 con su estado', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      response({ error: 'Falta el token de autenticación' }, 401),
    )
    const repository = createRepository(fetchImpl)

    await expect(repository.listProjects()).rejects.toMatchObject({
      name: 'HttpError',
      status: 401,
      message: 'Falta el token de autenticación',
    })
  })
})
