import { useEffect, useState } from 'react'
import { AuthClient } from '../infrastructure/AuthClient'
import { isUnauthorized } from '../infrastructure/errors'
import {
  clearSession,
  readSession,
  readToken,
  saveSession,
} from '../infrastructure/tokenStorage'
import type { Session } from '../models/Auth'
import type { IProjectExporter } from '../models/ports/IExporter'
import type { IProjectRepository } from '../models/ports/IProjectRepository'
import AuthenticatedApp from './AuthenticatedApp'
import AuthView from './AuthView'

const defaultAuthClient = new AuthClient()

interface AppProps {
  repository?: IProjectRepository
  exporter?: IProjectExporter
  authClient?: AuthClient
  /**
   * Atajo para tests: `null` fuerza el login, una sesión fuerza la app y
   * omitir la prop hace el arranque real leyendo `localStorage` y `/auth/me`.
   */
  initialSession?: Session | null
}

/**
 * Puerta de entrada de la aplicación. Lo primero que se ve sin sesión es el
 * login; con token guardado se valida contra `/auth/me` antes de mostrar la
 * biblioteca. Un fallo de red conserva la sesión para el modo offline.
 */
export default function App({
  repository,
  exporter,
  authClient,
  initialSession,
}: AppProps) {
  const client = authClient ?? defaultAuthClient
  const [session, setSession] = useState<Session | null>(() =>
    initialSession === undefined ? readSession() : initialSession,
  )
  const [checking, setChecking] = useState(() =>
    initialSession === undefined && Boolean(readToken()),
  )

  useEffect(() => {
    if (initialSession !== undefined) return

    const token = readToken()
    if (!token) {
      return
    }
    const validToken: string = token

    let active = true
    async function validate() {
      try {
        const user = await client.me(validToken)
        if (!active) return
        const next = { token: validToken, user }
        saveSession(next)
        setSession(next)
      } catch (reason) {
        if (!active) return
        if (isUnauthorized(reason)) {
          clearSession()
          setSession(null)
        } else {
          // Sin red no se puede validar, pero tampoco se expulsa al usuario:
          // se conserva la sesión guardada para trabajar con la caché local.
          setSession(readSession())
        }
      } finally {
        if (active) setChecking(false)
      }
    }

    void validate()
    return () => { active = false }
  }, [client, initialSession])

  function handleAuthenticated(next: Session) {
    saveSession(next)
    setSession(next)
  }

  function handleLogout() {
    clearSession()
    setSession(null)
  }

  if (checking) {
    return (
      <main className="auth-view">
        <p className="auth-loading" role="status">Abriendo tu sesión…</p>
      </main>
    )
  }

  if (!session) {
    return (
      <AuthView client={client} onAuthenticated={handleAuthenticated} />
    )
  }

  return (
    <AuthenticatedApp
      key={session.user.id}
      session={session}
      onLogout={handleLogout}
      repository={repository}
      exporter={exporter}
    />
  )
}
