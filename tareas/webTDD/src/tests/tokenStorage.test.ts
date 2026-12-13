import {
  clearSession,
  readSession,
  readToken,
  readUser,
  saveSession,
} from '../infrastructure/tokenStorage'

const session = {
  token: 'token-123',
  user: { id: 'user-1', email: 'ada@example.com' },
}

describe('tokenStorage', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('guarda y recupera token y usuario', () => {
    saveSession(session)

    expect(readToken()).toBe('token-123')
    expect(readUser()).toEqual(session.user)
    expect(readSession()).toEqual(session)
  })

  it('devuelve null cuando no hay sesión guardada', () => {
    expect(readSession()).toBeNull()
    expect(readUser()).toBeNull()
  })

  it('ignora un usuario corrupto o incompleto', () => {
    localStorage.setItem('webtdd:token', 'token-123')
    localStorage.setItem('webtdd:user', '{ roto')

    expect(readUser()).toBeNull()
    expect(readSession()).toBeNull()

    localStorage.setItem('webtdd:user', JSON.stringify({ id: 'solo-id' }))
    expect(readSession()).toBeNull()
  })

  it('limpia token y usuario', () => {
    saveSession(session)

    clearSession()

    expect(readToken()).toBeNull()
    expect(readUser()).toBeNull()
    expect(localStorage.getItem('webtdd:token')).toBeNull()
    expect(localStorage.getItem('webtdd:user')).toBeNull()
  })
})
