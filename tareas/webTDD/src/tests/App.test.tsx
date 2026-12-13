import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthClient } from '../infrastructure/AuthClient'
import type { Session } from '../models/Auth'
import type { IProjectExporter } from '../models/ports/IExporter'
import type { IProjectRepository } from '../models/ports/IProjectRepository'
import App from '../views/App'
import { InMemoryProjectRepository } from './fakes/InMemoryProjectRepository'
import { buildContentSlide, buildProject } from './factories/projectFactory'

const testSession: Session = {
  token: 'session-token',
  user: { id: 'user-1', email: 'ada@example.com' },
}

function renderApp(
  repository: IProjectRepository,
  exporter?: IProjectExporter,
) {
  return render(
    <App
      repository={repository}
      exporter={exporter}
      initialSession={testSession}
    />,
  )
}

function createClient(overrides: Partial<AuthClient> = {}): AuthClient {
  return {
    register: jest.fn(),
    login: jest.fn(),
    me: jest.fn(),
    ...overrides,
  } as unknown as AuthClient
}

async function openProject(name: string) {
  await userEvent.click(await screen.findByRole('button', { name }))
}

describe('editor de presentaciones', () => {
  beforeEach(() => {
    localStorage.clear()
  })
  it('protege también los datos de una presentación todavía no creada', async () => {
    const repository = new InMemoryProjectRepository()
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false)
    const user = userEvent.setup()
    renderApp(repository)
    await user.click(await screen.findByRole('button', { name: 'Nuevo proyecto' }))
    await user.type(screen.getByLabelText('Nombre del proyecto'), 'Borrador nuevo')
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(confirm).toHaveBeenCalled()
    expect(screen.getByLabelText('Nombre del proyecto')).toHaveValue('Borrador nuevo')
    confirm.mockReturnValue(true)
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    const beforeUnload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(beforeUnload)
    expect(beforeUnload.defaultPrevented).toBe(false)
  })

  it('crea un proyecto, edita una diapositiva y recupera su contenido al reabrir', async () => {
    const repository = new InMemoryProjectRepository()
    const user = userEvent.setup()
    const first = renderApp(repository)
    await user.click(await screen.findByRole('button', { name: 'Nuevo proyecto' }))
    await user.type(screen.getByLabelText('Nombre del proyecto'), 'Mi presentación')
    await user.type(screen.getByLabelText('Autor'), 'Ada')
    await user.type(screen.getByLabelText('Tema'), 'Computación')
    await user.click(screen.getByRole('button', { name: 'Crear presentación' }))
    await user.click(await screen.findByRole('button', { name: 'Añadir diapositiva' }))
    const title = await screen.findByLabelText('Título de la diapositiva')
    await user.clear(title)
    await user.type(title, 'Primer tema')
    await user.type(screen.getByLabelText('Texto'), 'Contenido persistente')
    await user.selectOptions(screen.getByLabelText('Formato'), 'text-and-image')
    await user.type(screen.getByLabelText('URL de imagen'), 'https://example.com/photo.png')
    await user.type(screen.getByLabelText('Descripción de la imagen'), 'Un diagrama')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await screen.findByText('Cambios guardados')
    expect(repository.savedProjects.at(-1)?.slides[1]).toMatchObject({ title: 'Primer tema', body: 'Contenido persistente', layout: 'text-and-image', imageAlt: 'Un diagrama' })
    first.unmount()

    renderApp(repository)
    await openProject('Mi presentación')
    await user.click(screen.getByRole('button', { name: '2. Primer tema' }))
    expect(screen.getByLabelText('Texto')).toHaveValue('Contenido persistente')
  })

  it('conserva el borrador y permite reintentar si falla el guardado', async () => {
    const repository = new InMemoryProjectRepository()
    const project = buildProject({ name: 'Proyecto guardado' })
    repository.seed(project)
    const user = userEvent.setup()
    renderApp(repository)
    await openProject(project.name)
    await user.type(screen.getByLabelText('Título de la diapositiva'), ' editado')
    repository.saveError = new Error('Sin espacio')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin espacio')
    expect(screen.getByLabelText('Título de la diapositiva')).toHaveValue(`${project.slides[0].title} editado`)
    expect(repository.savedProjects).toHaveLength(0)
    repository.saveError = null
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await screen.findByText('Cambios guardados')
  })

  it('oculta el aviso de error al cambiar de proyecto', async () => {
    const repository = new InMemoryProjectRepository()
    const first = buildProject({ id: 'first', name: 'Primero' })
    const second = buildProject({ id: 'second', name: 'Segundo' })
    repository.seed(first, second)
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()
    renderApp(repository)

    await openProject('Primero')
    await user.type(screen.getByLabelText('Título de la diapositiva'), ' editado')
    repository.saveError = new Error('Sin conexión')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin conexión')

    repository.saveError = null
    await openProject('Segundo')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    confirm.mockRestore()
  })

  it('avisa antes de abandonar un borrador o cerrar la página', async () => {
    const repository = new InMemoryProjectRepository()
    const project = buildProject()
    project.slides.push(buildContentSlide({ title: 'Segundo' }))
    repository.seed(project)
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false)
    const user = userEvent.setup()
    renderApp(repository)
    await openProject(project.name)
    await user.type(screen.getByLabelText('Título de la diapositiva'), ' editado')
    await user.click(screen.getByRole('button', { name: '2. Segundo' }))
    expect(confirm).toHaveBeenCalled()
    expect(screen.getByLabelText('Título de la diapositiva')).toHaveValue(`${project.slides[0].title} editado`)
    const beforeUnload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(beforeUnload)
    expect(beforeUnload.defaultPrevented).toBe(true)
  })

  it('presenta las diapositivas, limita la navegación y sale con Escape', async () => {
    const repository = new InMemoryProjectRepository()
    const project = buildProject()
    project.slides.push(buildContentSlide({ title: 'Desarrollo' }))
    repository.seed(project)
    const user = userEvent.setup()
    renderApp(repository)
    await openProject(project.name)
    await user.click(screen.getByRole('button', { name: 'Presentar' }))
    const presentation = await screen.findByRole('region', { name: 'Presentación' })
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled()
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(presentation).toHaveTextContent('Desarrollo')
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled()
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(presentation).toHaveTextContent('Desarrollo')
    fireEvent.keyDown(window, { key: 'Escape' })
    await screen.findByLabelText('Título de la diapositiva')
  })

  it('solicita pantalla completa y permite continuar si el navegador la rechaza', async () => {
    const repository = new InMemoryProjectRepository()
    const project = buildProject()
    repository.seed(project)
    const request = jest.fn().mockRejectedValue(new Error('No permitido'))
    Object.defineProperty(document.documentElement, 'requestFullscreen', { configurable: true, value: request })
    renderApp(repository)
    await openProject(project.name)
    await userEvent.click(screen.getByRole('button', { name: 'Presentar' }))
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1))
    expect(await screen.findByRole('region', { name: 'Presentación' })).toBeInTheDocument()
    expect(await screen.findByText(/No se pudo activar la pantalla completa/)).toBeInTheDocument()
    Reflect.deleteProperty(document.documentElement, 'requestFullscreen')
  })

  it('confirma la eliminación de un proyecto con sus diapositivas', async () => {
    const repository = new InMemoryProjectRepository()
    const project = buildProject()
    repository.seed(project)
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false)
    renderApp(repository)
    await openProject(project.name)
    await userEvent.click(screen.getByRole('button', { name: 'Eliminar proyecto' }))
    expect(repository.deletedIds).toEqual([])
    confirm.mockReturnValue(true)
    await userEvent.click(screen.getByRole('button', { name: 'Eliminar proyecto' }))
    await waitFor(() => expect(repository.deletedIds).toEqual([project.id]))
  })

  it('exporta la presentación guardada en HTML y PDF', async () => {
    const repository = new InMemoryProjectRepository()
    const project = buildProject()
    repository.seed(project)
    const exporter = {
      toHtml: jest.fn(),
      exportHtml: jest.fn(),
      exportPdf: jest.fn(),
    }
    renderApp(repository, exporter)
    expect(await screen.findByRole('button', { name: 'Exportar HTML' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Exportar PDF' })).toBeDisabled()

    await openProject(project.name)
    await userEvent.click(screen.getByRole('button', { name: 'Exportar HTML' }))
    await userEvent.click(screen.getByRole('button', { name: 'Exportar PDF' }))

    expect(exporter.exportHtml).toHaveBeenCalledWith(project)
    expect(exporter.exportPdf).toHaveBeenCalledWith(project)
  })

  it('muestra el error cuando la exportación falla', async () => {
    const repository = new InMemoryProjectRepository()
    const project = buildProject()
    repository.seed(project)
    const exporter = {
      toHtml: jest.fn(),
      exportHtml: jest.fn(),
      exportPdf: jest.fn(() => {
        throw new Error('Ventana bloqueada')
      }),
    }
    renderApp(repository, exporter)
    await openProject(project.name)

    await userEvent.click(screen.getByRole('button', { name: 'Exportar PDF' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Ventana bloqueada')
  })

  it('pide confirmación antes de exportar cambios sin guardar', async () => {
    const repository = new InMemoryProjectRepository()
    const project = buildProject()
    repository.seed(project)
    const exporter = {
      toHtml: jest.fn(),
      exportHtml: jest.fn(),
      exportPdf: jest.fn(),
    }
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false)
    renderApp(repository, exporter)
    await openProject(project.name)
    await userEvent.type(screen.getByLabelText('Título de la diapositiva'), ' editado')

    await userEvent.click(screen.getByRole('button', { name: 'Exportar HTML' }))

    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('cambios sin guardar'))
    expect(exporter.exportHtml).not.toHaveBeenCalled()
  })

  it('muestra el login como primera pantalla cuando no hay sesión', () => {
    render(<App initialSession={null} />)

    expect(
      screen.getByRole('heading', { name: 'Inicia sesión' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Nuevo proyecto' }),
    ).not.toBeInTheDocument()
  })

  it('autentica desde el login y abre la biblioteca', async () => {
    const repository = new InMemoryProjectRepository()
    const client = createClient({
      login: jest.fn().mockResolvedValue(testSession),
    })
    const user = userEvent.setup()

    render(
      <App
        authClient={client}
        repository={repository}
        initialSession={null}
      />,
    )

    await user.type(screen.getByLabelText('Correo'), 'ada@example.com')
    await user.type(screen.getByLabelText('Contraseña'), 'secreto-largo')
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    expect(
      await screen.findByRole('button', { name: 'Nuevo proyecto' }),
    ).toBeInTheDocument()
    expect(localStorage.getItem('webtdd:token')).toBe(testSession.token)
  })

  it('valida el token guardado antes de abrir la biblioteca', async () => {
    const repository = new InMemoryProjectRepository()
    const client = createClient({
      me: jest.fn().mockResolvedValue(testSession.user),
    })
    localStorage.setItem('webtdd:token', 'stored-token')

    render(<App authClient={client} repository={repository} />)

    expect(
      await screen.findByRole('button', { name: 'Nuevo proyecto' }),
    ).toBeInTheDocument()
    expect(client.me).toHaveBeenCalledWith('stored-token')
  })

  it('vuelve al login si el token guardado ya no es válido', async () => {
    const repository = new InMemoryProjectRepository()
    const client = createClient({
      me: jest.fn().mockRejectedValue(
        Object.assign(new Error('Token inválido o expirado'), { status: 401 }),
      ),
    })
    localStorage.setItem('webtdd:token', 'stored-token')

    render(<App authClient={client} repository={repository} />)

    expect(
      await screen.findByRole('heading', { name: 'Inicia sesión' }),
    ).toBeInTheDocument()
    expect(localStorage.getItem('webtdd:token')).toBeNull()
  })

  it('mantiene la sesión guardada si /me falla por red', async () => {
    const repository = new InMemoryProjectRepository()
    const client = createClient({
      me: jest.fn().mockRejectedValue(new Error('Sin conexión')),
    })
    localStorage.setItem('webtdd:token', 'stored-token')
    localStorage.setItem('webtdd:user', JSON.stringify(testSession.user))

    render(<App authClient={client} repository={repository} />)

    expect(
      await screen.findByRole('button', { name: 'Nuevo proyecto' }),
    ).toBeInTheDocument()
    expect(localStorage.getItem('webtdd:token')).toBe('stored-token')
  })

  it('cierra sesión y limpia el token guardado', async () => {
    const repository = new InMemoryProjectRepository()
    const user = userEvent.setup()
    renderApp(repository)

    await user.click(
      await screen.findByRole('button', { name: 'Cerrar sesión' }),
    )

    expect(
      await screen.findByRole('heading', { name: 'Inicia sesión' }),
    ).toBeInTheDocument()
    expect(localStorage.getItem('webtdd:token')).toBeNull()
  })

  it('cierra sesión si el repositorio responde 401', async () => {
    const repository = new InMemoryProjectRepository()
    repository.listError = Object.assign(
      new Error('Token inválido o expirado'),
      { status: 401 },
    )

    renderApp(repository)

    expect(
      await screen.findByRole('heading', { name: 'Inicia sesión' }),
    ).toBeInTheDocument()
  })
})
