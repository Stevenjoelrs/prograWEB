import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthClient, AuthError } from '../infrastructure/AuthClient'
import type { Session } from '../models/Auth'
import AuthView from '../views/AuthView'

const session: Session = {
  token: 'token-123',
  user: { id: 'user-1', email: 'ada@example.com' },
}

function createClient(overrides: Partial<AuthClient> = {}): AuthClient {
  return {
    register: jest.fn(),
    login: jest.fn(),
    me: jest.fn(),
    ...overrides,
  } as unknown as AuthClient
}

describe('AuthView', () => {
  it('inicia sesión y entrega la sesión al autenticarse', async () => {
    const client = createClient({
      login: jest.fn().mockResolvedValue(session),
    })
    const onAuthenticated = jest.fn()
    const user = userEvent.setup()

    render(<AuthView client={client} onAuthenticated={onAuthenticated} />)

    expect(screen.getByRole('heading', { name: 'Inicia sesión' })).toBeInTheDocument()

    await user.type(screen.getByLabelText('Correo'), 'ada@example.com')
    await user.type(screen.getByLabelText('Contraseña'), 'secreto-largo')
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    await waitFor(() =>
      expect(onAuthenticated).toHaveBeenCalledWith(session),
    )
    expect(client.login).toHaveBeenCalledWith('ada@example.com', 'secreto-largo')
  })

  it('muestra el error del servidor y no autentica', async () => {
    const client = createClient({
      login: jest.fn().mockRejectedValue(
        new AuthError('Credenciales inválidas', 401),
      ),
    })
    const onAuthenticated = jest.fn()
    const user = userEvent.setup()

    render(<AuthView client={client} onAuthenticated={onAuthenticated} />)

    await user.type(screen.getByLabelText('Correo'), 'ada@example.com')
    await user.type(screen.getByLabelText('Contraseña'), 'incorrecta')
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Credenciales inválidas',
    )
    expect(onAuthenticated).not.toHaveBeenCalled()
  })

  it('cambia a registro y crea la cuenta', async () => {
    const client = createClient({
      register: jest.fn().mockResolvedValue(session),
    })
    const onAuthenticated = jest.fn()
    const user = userEvent.setup()

    render(<AuthView client={client} onAuthenticated={onAuthenticated} />)

    await user.click(
      screen.getByRole('button', { name: '¿No tienes cuenta? Crear una' }),
    )
    expect(
      screen.getByRole('heading', { name: 'Crea tu cuenta' }),
    ).toBeInTheDocument()

    await user.type(screen.getByLabelText('Correo'), 'ada@example.com')
    await user.type(screen.getByLabelText('Contraseña'), 'secreto-largo')
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }))

    await waitFor(() =>
      expect(onAuthenticated).toHaveBeenCalledWith(session),
    )
    expect(client.register).toHaveBeenCalledWith(
      'ada@example.com',
      'secreto-largo',
    )
  })

  it('deshabilita el formulario mientras espera al servidor', async () => {
    let resolveLogin: (value: Session | PromiseLike<Session>) => void = () => {}
    const client = createClient({
      login: jest.fn().mockReturnValue(
        new Promise<Session>(resolve => { resolveLogin = resolve }),
      ),
    })
    const onAuthenticated = jest.fn()
    const user = userEvent.setup()

    render(<AuthView client={client} onAuthenticated={onAuthenticated} />)

    await user.type(screen.getByLabelText('Correo'), 'ada@example.com')
    await user.type(screen.getByLabelText('Contraseña'), 'secreto-largo')
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    expect(screen.getByLabelText('Correo')).toBeDisabled()
    expect(screen.getByLabelText('Contraseña')).toBeDisabled()

    resolveLogin(session)
    await waitFor(() =>
      expect(onAuthenticated).toHaveBeenCalledWith(session),
    )
  })
})
