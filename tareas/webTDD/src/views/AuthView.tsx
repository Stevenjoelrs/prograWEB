import { useState } from 'react'
import { AuthClient, AuthError } from '../infrastructure/AuthClient'
import type { Session } from '../models/Auth'
import Button from './components/Button'

const defaultClient = new AuthClient()

interface AuthViewProps {
  onAuthenticated: (session: Session) => void
  client?: AuthClient
}

type Mode = 'login' | 'register'

/**
 * Pantalla de entrada al sistema. Reutiliza la identidad visual de la app:
 * fondo negro, tipografía Inter, acento rojo, bordes rectos y botones de 44px.
 * No guarda la sesión ni navega: solo informa a `App` cuando el servidor
 * devuelve un token válido.
 */
export default function AuthView({
  onAuthenticated,
  client = defaultClient,
}: AuthViewProps) {
  const [mode, setMode] = useState<Mode>('login')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const email = String(data.get('email') ?? '')
    const password = String(data.get('password') ?? '')

    setBusy(true)
    setError(null)
    try {
      const session = mode === 'login'
        ? await client.login(email, password)
        : await client.register(email, password)
      onAuthenticated(session)
    } catch (reason) {
      setError(reason instanceof AuthError
        ? reason.message
        : 'No se pudo conectar con el servidor')
    } finally {
      setBusy(false)
    }
  }

  function switchMode() {
    setError(null)
    setMode(current => current === 'login' ? 'register' : 'login')
  }

  const isLogin = mode === 'login'

  return (
    <main className="auth-view">
      <section className="auth-panel" aria-labelledby="auth-heading">
        <div className="wordmark auth-brand">
          <span className="brand-mark" aria-hidden="true" />
          DIAPOSITIVAS<span className="brand-dot">.</span>
        </div>

        <p className="eyebrow">Biblioteca personal</p>
        <h1 id="auth-heading">
          {isLogin ? 'Inicia sesión' : 'Crea tu cuenta'}
        </h1>
        <p className="intro">
          {isLogin
            ? 'Entra para abrir tus presentaciones. Se guardan en el servidor y en este dispositivo.'
            : 'Tu biblioteca quedará ligada a este correo. Podrás abrirla desde cualquier navegador.'}
        </p>

        {error && (
          <p className="error-message" role="alert">{error}</p>
        )}

        <form key={mode} onSubmit={submit}>
          <fieldset disabled={busy} className="form-grid">
            <label className="field wide">
              Correo
              <input
                name="email"
                type="email"
                required
                autoComplete="email"
                autoFocus
                placeholder="tu@correo.com"
              />
            </label>
            <label className="field wide">
              Contraseña
              <input
                name="password"
                type="password"
                required
                minLength={8}
                maxLength={200}
                autoComplete={isLogin ? 'current-password' : 'new-password'}
              />
            </label>
            <div className="button-row wide">
              <Button
                type="submit"
                size="md"
                label={busy
                  ? 'Un momento…'
                  : isLogin ? 'Entrar' : 'Crear cuenta'}
              />
            </div>
          </fieldset>
        </form>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="auth-switch"
          label={isLogin
            ? '¿No tienes cuenta? Crear una'
            : '¿Ya tienes cuenta? Iniciar sesión'}
          onClick={switchMode}
        />

        <p className="auth-note">
          La contraseña viaja solo al servidor para verificar tu identidad.
          No se guarda en el navegador.
        </p>
      </section>
    </main>
  )
}
