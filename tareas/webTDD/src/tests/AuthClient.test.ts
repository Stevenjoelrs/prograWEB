import { AuthClient, AuthError } from '../infrastructure/AuthClient'

function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response
}

function createClient(fetchImpl: jest.Mock) {
  return new AuthClient({
    baseUrl: 'http://api.test/api/auth',
    fetchImpl: fetchImpl as unknown as typeof fetch,
  })
}

const session = {
  token: 'token-123',
  user: { id: 'user-1', email: 'ada@example.com' },
}

describe('AuthClient', () => {
  it('registra un usuario y devuelve token y datos públicos', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response(session, 201))
    const client = createClient(fetchImpl)

    await expect(
      client.register('ada@example.com', 'secreto-largo'),
    ).resolves.toEqual(session)

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://api.test/api/auth/register',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          accept: 'application/json',
          'content-type': 'application/json',
        }),
        body: JSON.stringify({
          email: 'ada@example.com',
          password: 'secreto-largo',
        }),
      }),
    )
  })

  it('inicia sesión con email y contraseña', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response(session))
    const client = createClient(fetchImpl)

    await expect(
      client.login('ada@example.com', 'secreto-largo'),
    ).resolves.toEqual(session)

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://api.test/api/auth/login',
      expect.objectContaining({ method: 'POST' }),
    )
  })

  it('propaga el mensaje y el estado del servidor', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      response({ error: 'El correo ya está registrado' }, 409),
    )
    const client = createClient(fetchImpl)

    const error = await client
      .register('ada@example.com', 'secreto-largo')
      .catch(reason => reason)

    expect(error).toBeInstanceOf(AuthError)
    expect(error).toMatchObject({
      status: 409,
      message: 'El correo ya está registrado',
    })
  })

  it('usa el código HTTP si la respuesta de error no es JSON', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: false,
      status: 502,
      json: async () => { throw new Error('Sin JSON') },
    } as unknown as Response)
    const client = createClient(fetchImpl)

    await expect(
      client.login('ada@example.com', 'secreto-largo'),
    ).rejects.toThrow('Error 502')
  })

  it('consulta el usuario actual con el token como Bearer', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response(session.user))
    const client = createClient(fetchImpl)

    await expect(client.me('token-123')).resolves.toEqual(session.user)

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://api.test/api/auth/me',
      expect.objectContaining({
        headers: expect.objectContaining({
          authorization: 'Bearer token-123',
        }),
      }),
    )
  })

  it('propaga un 401 al consultar el usuario actual', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      response({ error: 'Token inválido o expirado' }, 401),
    )
    const client = createClient(fetchImpl)

    await expect(client.me('token-vencido')).rejects.toMatchObject({
      name: 'AuthError',
      status: 401,
      message: 'Token inválido o expirado',
    })
  })
})
