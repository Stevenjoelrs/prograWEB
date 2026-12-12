const MAX_NAME = 200
const MAX_TEXT = 200
const MAX_SLIDE_TITLE = 300
const MAX_SUBTITLE = 500
const MAX_BODY = 20_000
const MAX_IMAGE_URL = 2_048
const MAX_SLIDES = 200
const ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export class ValidationError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ValidationError'
    this.status = 400
  }
}

function fail(message) {
  throw new ValidationError(message)
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function id(value, field) {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) {
    fail(`El campo ${field} no es un identificador válido`)
  }
  return value
}

function text(value, field, { required = false, max = MAX_TEXT, trim = false } = {}) {
  if (value === undefined || value === null) {
    if (required) fail(`El campo ${field} es obligatorio`)
    return ''
  }
  if (typeof value !== 'string') fail(`El campo ${field} debe ser texto`)
  if (value.length > max) fail(`El campo ${field} supera los ${max} caracteres`)
  const normalized = trim ? value.trim() : value
  if (required && !normalized) fail(`El campo ${field} es obligatorio`)
  return normalized
}

function optionalText(value, field, max) {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') fail(`El campo ${field} debe ser texto`)
  if (value.length > max) fail(`El campo ${field} supera los ${max} caracteres`)
  return value
}

function isoDate(value, field) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) {
    fail(`El campo ${field} debe tener el formato AAAA-MM-DD`)
  }
  const date = new Date(`${value}T00:00:00.000Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    fail(`El campo ${field} no es una fecha válida`)
  }
  return value
}

function isoDateTime(value, field) {
  if (typeof value !== 'string') {
    fail(`El campo ${field} debe ser una fecha ISO 8601`)
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    fail(`El campo ${field} no es una fecha válida`)
  }
  return date.toISOString()
}

function imageUrl(value, field) {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string') fail(`El campo ${field} debe ser texto`)
  if (value.length > MAX_IMAGE_URL) {
    fail(`El campo ${field} supera los ${MAX_IMAGE_URL} caracteres`)
  }

  let url
  try {
    url = new URL(value)
  } catch {
    fail(`El campo ${field} no es una URL válida`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    fail(`El campo ${field} debe usar http o https`)
  }
  return value
}

function normalizeSlide(slide, index) {
  const field = `slides[${index}]`
  if (!isObject(slide)) fail(`La diapositiva ${index + 1} no es válida`)

  const type = slide.type
  if (type !== 'title' && type !== 'content') {
    fail(`El tipo de la diapositiva ${index + 1} no es válido`)
  }
  if (index === 0 && type !== 'title') {
    fail('La primera diapositiva debe ser la portada')
  }
  if (index > 0 && type !== 'content') {
    fail('Solo la primera diapositiva puede ser la portada')
  }

  const normalized = {
    id: id(slide.id, `${field}.id`),
    type,
    title: text(slide.title, `${field}.title`, { max: MAX_SLIDE_TITLE }),
  }

  if (type === 'title') {
    const subtitle = optionalText(slide.subtitle, `${field}.subtitle`, MAX_SUBTITLE)
    if (subtitle !== undefined) normalized.subtitle = subtitle
    return normalized
  }

  if (!['text-only', 'image-only', 'text-and-image'].includes(slide.layout)) {
    fail(`El formato de la diapositiva ${index + 1} no es válido`)
  }
  normalized.layout = slide.layout

  const body = optionalText(slide.body, `${field}.body`, MAX_BODY)
  if (body !== undefined) normalized.body = body

  const url = imageUrl(slide.imageUrl, `${field}.imageUrl`)
  if (url !== undefined) normalized.imageUrl = url

  const alt = optionalText(slide.imageAlt, `${field}.imageAlt`, MAX_SUBTITLE)
  if (alt !== undefined) normalized.imageAlt = alt

  return normalized
}

/**
 * Valida y normaliza un proyecto completo antes de guardarlo.
 *
 * Solo se conservan los campos conocidos por el modelo: así la base no
 * almacena propiedades arbitrarias enviadas por un cliente.
 */
export function validateProject(value) {
  if (!isObject(value)) fail('El proyecto debe ser un objeto')

  const name = text(value.name, 'name', {
    required: true,
    max: MAX_NAME,
    trim: true,
  })
  const author = text(value.author, 'author', {
    max: MAX_TEXT,
    trim: true,
  })
  const topic = text(value.topic, 'topic', {
    max: MAX_TEXT,
    trim: true,
  })

  if (!Array.isArray(value.slides) || value.slides.length === 0) {
    fail('El proyecto debe tener al menos una diapositiva')
  }
  if (value.slides.length > MAX_SLIDES) {
    fail(`El proyecto no puede tener más de ${MAX_SLIDES} diapositivas`)
  }

  return {
    id: id(value.id, 'id'),
    name,
    author,
    topic,
    date: isoDate(value.date, 'date'),
    slides: value.slides.map(normalizeSlide),
    createdAt: isoDateTime(value.createdAt, 'createdAt'),
    updatedAt: isoDateTime(value.updatedAt, 'updatedAt'),
  }
}

const MAX_EMAIL = 254
const MIN_PASSWORD = 8
const MAX_PASSWORD = 200
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Valida las credenciales de registro y login antes de tocar la base.
 *
 * El email se normaliza (trim + minúsculas) porque la identidad debe ser
 * estable y el esquema compara sin distinguir mayúsculas. La contraseña NO se
 * recorta: los espacios forman parte de lo que el usuario eligió.
 */
export function validateCredentials(value) {
  if (!isObject(value)) fail('Las credenciales deben ser un objeto')

  const email = text(value.email, 'email', {
    required: true,
    max: MAX_EMAIL,
    trim: true,
  }).toLowerCase()

  if (!EMAIL_PATTERN.test(email)) fail('El campo email no es válido')

  if (typeof value.password !== 'string') {
    fail('El campo password debe ser texto')
  }
  if (value.password.length < MIN_PASSWORD) {
    fail(`La contraseña debe tener al menos ${MIN_PASSWORD} caracteres`)
  }
  if (value.password.length > MAX_PASSWORD) {
    fail(`La contraseña no puede superar los ${MAX_PASSWORD} caracteres`)
  }

  return { email, password: value.password }
}
