/** Usuario público que devuelve la API. Nunca incluye contraseña ni hash. */
export interface AuthUser {
  id: string
  email: string
}

/** Credencial emitida por el backend y usuario al que pertenece. */
export interface Session {
  token: string
  user: AuthUser
}
