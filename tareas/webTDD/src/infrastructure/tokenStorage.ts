import type { AuthUser, Session } from '../models/Auth'

export const TOKEN_KEY = 'webtdd:token'
export const USER_KEY = 'webtdd:user'

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    // Safari privado o políticas estrictas pueden lanzar al acceder.
    return null
  }
}

export function readToken(): string | null {
  return storage()?.getItem(TOKEN_KEY) ?? null
}

export function readUser(): AuthUser | null {
  const raw = storage()?.getItem(USER_KEY)
  if (!raw) return null

  try {
    const value = JSON.parse(raw) as Partial<AuthUser>
    return typeof value.id === 'string' && typeof value.email === 'string'
      ? { id: value.id, email: value.email }
      : null
  } catch {
    // Un JSON corrupto no debe tumbar el arranque: se pide login.
    return null
  }
}

export function readSession(): Session | null {
  const token = readToken()
  const user = readUser()
  return token && user ? { token, user } : null
}

export function saveSession(session: Session): void {
  const store = storage()
  store?.setItem(TOKEN_KEY, session.token)
  store?.setItem(USER_KEY, JSON.stringify(session.user))
}

export function clearSession(): void {
  const store = storage()
  store?.removeItem(TOKEN_KEY)
  store?.removeItem(USER_KEY)
}
