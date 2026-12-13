/**
 * Un 401 no significa “servidor no disponible”: significa que la credencial
 * ya no sirve. Se comprueba la forma del error para no acoplar las capas
 * superiores a `HttpError` ni a `AuthError`.
 */
export function isUnauthorized(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('status' in error)) {
    return false
  }
  return (error as { status?: unknown }).status === 401
}
