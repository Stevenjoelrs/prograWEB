import assert from 'node:assert/strict'
import test from 'node:test'
import { validateCredentials, ValidationError } from './validation.js'

test('normaliza el correo y conserva la contraseña tal cual', () => {
  assert.deepEqual(
    validateCredentials({
      email: '  Persona@Example.com ',
      password: ' con espacios ',
    }),
    { email: 'persona@example.com', password: ' con espacios ' },
  )
})

test('rechaza credenciales que no son un objeto', () => {
  assert.throws(() => validateCredentials(null), ValidationError)
})

test('rechaza un correo inválido', () => {
  assert.throws(
    () => validateCredentials({ email: 'sin-arroba', password: 'secreto-largo' }),
    /email no es válido/,
  )
})

test('rechaza una contraseña demasiado corta', () => {
  assert.throws(
    () => validateCredentials({ email: 'a@b.com', password: 'corta' }),
    /al menos 8 caracteres/,
  )
})

test('rechaza una contraseña demasiado larga', () => {
  assert.throws(
    () => validateCredentials({ email: 'a@b.com', password: 'x'.repeat(201) }),
    /no puede superar los 200 caracteres/,
  )
})

test('rechaza una contraseña que no es texto', () => {
  assert.throws(
    () => validateCredentials({ email: 'a@b.com', password: 12345678 }),
    /password debe ser texto/,
  )
})
