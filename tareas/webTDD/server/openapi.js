const projectExample = {
  id: 'demo-project',
  name: 'Presentación de ejemplo',
  author: 'Ada Lovelace',
  topic: 'Computación',
  date: '2026-01-01',
  slides: [
    {
      id: 'slide-1',
      type: 'title',
      title: 'Presentación de ejemplo',
      subtitle: 'Computación',
    },
    {
      id: 'slide-2',
      type: 'content',
      layout: 'text-and-image',
      title: 'Primera idea',
      body: 'Una diapositiva de ejemplo con texto e imagen.',
      imageUrl: 'https://example.com/diagrama.png',
      imageAlt: 'Diagrama de ejemplo',
    },
  ],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const errorResponse = {
  description: 'La petición no es válida o el recurso no existe.',
  content: {
    'application/json': {
      schema: { $ref: '#/components/schemas/Error' },
      example: { error: 'Proyecto no encontrado' },
    },
  },
}

const unauthorizedResponse = {
  description: 'Falta el token, no es válido o la cuenta ya no existe.',
  content: {
    'application/json': {
      schema: { $ref: '#/components/schemas/Error' },
      example: { error: 'Token inválido o expirado' },
    },
  },
}

const authExample = {
  token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
  user: {
    id: 'usuario-1',
    email: 'ada@example.com',
  },
}

/**
 * Contrato OpenAPI del backend.
 *
 * Se mantiene como objeto JavaScript para que las pruebas y Swagger UI usen
 * exactamente la misma definición, sin depender de archivos YAML externos.
 */
export const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'webTDD API',
    version: '1.0.0',
    description: [
      'API REST para guardar, consultar y eliminar presentaciones completas.',
      '',
      'El cliente envía el proyecto entero en cada `PUT`: la API valida la',
      'portada, los layouts, las fechas y las URLs de imagen antes de escribir',
      'en SQLite. Los proyectos se devuelven ordenados por `updatedAt`',
      'descendente.',
      '',
      'Las rutas de `/projects` exigen un JWT. Obtén el token en',
      '`/auth/register` o `/auth/login` y envíalo como',
      '`Authorization: Bearer <token>`.',
    ].join('\n'),
  },
  servers: [
    {
      url: '/api',
      description: 'API de webTDD (mismo origen, proxy de Nginx o Vite)',
    },
  ],
  tags: [
    {
      name: 'Autenticación',
      description: 'Registro, inicio de sesión y usuario actual.',
    },
    {
      name: 'Proyectos',
      description: 'CRUD de presentaciones y sus diapositivas.',
    },
    {
      name: 'Estado',
      description: 'Comprobación de disponibilidad del servicio.',
    },
  ],
  paths: {
    '/auth/register': {
      post: {
        tags: ['Autenticación'],
        summary: 'Crea una cuenta y devuelve un token',
        operationId: 'registerUser',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/Credentials' },
              example: {
                email: 'ada@example.com',
                password: 'secreto-largo',
              },
            },
          },
        },
        responses: {
          201: {
            description: 'Cuenta creada y sesión iniciada.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/AuthResponse' },
                example: authExample,
              },
            },
          },
          400: errorResponse,
          409: {
            description: 'El correo ya está registrado.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Error' },
                example: { error: 'El correo ya está registrado' },
              },
            },
          },
        },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Autenticación'],
        summary: 'Inicia sesión y devuelve un token',
        operationId: 'loginUser',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/Credentials' },
              example: {
                email: 'ada@example.com',
                password: 'secreto-largo',
              },
            },
          },
        },
        responses: {
          200: {
            description: 'Sesión iniciada.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/AuthResponse' },
                example: authExample,
              },
            },
          },
          400: errorResponse,
          401: {
            description: 'Credenciales inválidas.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Error' },
                example: { error: 'Credenciales inválidas' },
              },
            },
          },
        },
      },
    },
    '/auth/me': {
      get: {
        tags: ['Autenticación'],
        summary: 'Devuelve el usuario autenticado',
        operationId: 'getCurrentUser',
        security: [{ bearerAuth: [] }],
        responses: {
          200: {
            description: 'Usuario dueño del token.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/User' },
                example: authExample.user,
              },
            },
          },
          401: unauthorizedResponse,
        },
      },
    },
    '/health': {
      get: {
        tags: ['Estado'],
        summary: 'Comprueba que el servicio está vivo',
        operationId: 'getHealth',
        responses: {
          200: {
            description: 'Servicio disponible.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Health' },
                example: { ok: true, uptime: 12.34 },
              },
            },
          },
        },
      },
    },
    '/projects': {
      get: {
        tags: ['Proyectos'],
        summary: 'Lista las presentaciones del usuario autenticado',
        operationId: 'listProjects',
        security: [{ bearerAuth: [] }],
        description:
          'Devuelve solo los proyectos que pertenecen al usuario dueño del token, incluidos sus diapositivas, ordenados por fecha de actualización descendente.',
        responses: {
          200: {
            description: 'Biblioteca de proyectos del usuario.',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['projects'],
                  properties: {
                    projects: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/Project' },
                    },
                  },
                },
                example: { projects: [projectExample] },
              },
            },
          },
          401: unauthorizedResponse,
        },
      },
    },
    '/projects/{id}': {
      parameters: [
        {
          name: 'id',
          in: 'path',
          required: true,
          description: 'Identificador del proyecto. Debe coincidir con el id del cuerpo.',
          schema: {
            type: 'string',
            pattern: '^[A-Za-z0-9_-]{1,100}$',
          },
          example: 'demo-project',
        },
      ],
      get: {
        tags: ['Proyectos'],
        summary: 'Recupera una presentación del usuario autenticado',
        operationId: 'getProject',
        security: [{ bearerAuth: [] }],
        description:
          'Solo devuelve el proyecto si pertenece al usuario dueño del token.',
        responses: {
          200: {
            description: 'Proyecto encontrado.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Project' },
                example: projectExample,
              },
            },
          },
          401: unauthorizedResponse,
          404: errorResponse,
        },
      },
      put: {
        tags: ['Proyectos'],
        summary: 'Crea o reemplaza una presentación propia',
        operationId: 'saveProject',
        security: [{ bearerAuth: [] }],
        description: [
          'Hace un upsert del proyecto completo. El id del cuerpo debe coincidir',
          'con el id de la URL. La primera diapositiva debe ser de tipo `title`;',
          'las demás, de tipo `content`. Se conserva `createdAt` si el proyecto',
          'ya existía. Si el proyecto existe y pertenece a otro usuario, responde',
          '404 sin revelar su existencia.',
        ].join('\n'),
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/Project' },
              example: projectExample,
            },
          },
        },
        responses: {
          200: {
            description: 'Proyecto guardado.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Project' },
                example: projectExample,
              },
            },
          },
          400: errorResponse,
          401: unauthorizedResponse,
          404: errorResponse,
          413: {
            description: 'El cuerpo supera el límite configurado (`MAX_BODY`).',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Error' },
                example: { error: 'El proyecto es demasiado grande' },
              },
            },
          },
        },
      },
      delete: {
        tags: ['Proyectos'],
        summary: 'Elimina una presentación propia',
        operationId: 'deleteProject',
        security: [{ bearerAuth: [] }],
        description:
          'Elimina el proyecto del usuario autenticado y todas sus diapositivas. Es idempotente: responde 204 aunque el proyecto no exista o sea de otro usuario.',
        responses: {
          204: {
            description: 'Proyecto eliminado (o ya inexistente).',
          },
          401: unauthorizedResponse,
        },
      },
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description:
          'Token devuelto por `/auth/register` o `/auth/login`. Se envía como `Authorization: Bearer <token>`.',
      },
    },
    schemas: {
      Credentials: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: {
            type: 'string',
            format: 'email',
            maxLength: 254,
            example: 'ada@example.com',
          },
          password: {
            type: 'string',
            format: 'password',
            minLength: 8,
            maxLength: 200,
            example: 'secreto-largo',
          },
        },
        example: {
          email: 'ada@example.com',
          password: 'secreto-largo',
        },
      },
      User: {
        type: 'object',
        required: ['id', 'email'],
        properties: {
          id: {
            type: 'string',
            example: 'usuario-1',
          },
          email: {
            type: 'string',
            format: 'email',
            example: 'ada@example.com',
          },
        },
        example: authExample.user,
      },
      AuthResponse: {
        type: 'object',
        required: ['token', 'user'],
        properties: {
          token: {
            type: 'string',
            description: 'JWT para el header `Authorization`.',
            example: authExample.token,
          },
          user: { $ref: '#/components/schemas/User' },
        },
        example: authExample,
      },
      Project: {
        type: 'object',
        required: ['id', 'name', 'date', 'slides', 'createdAt', 'updatedAt'],
        properties: {
          id: {
            type: 'string',
            pattern: '^[A-Za-z0-9_-]{1,100}$',
            example: 'demo-project',
          },
          name: {
            type: 'string',
            maxLength: 200,
            example: 'Presentación de ejemplo',
          },
          author: {
            type: 'string',
            maxLength: 200,
            example: 'Ada Lovelace',
          },
          topic: {
            type: 'string',
            maxLength: 200,
            example: 'Computación',
          },
          date: {
            type: 'string',
            format: 'date',
            example: '2026-01-01',
          },
          slides: {
            type: 'array',
            minItems: 1,
            maxItems: 200,
            items: { $ref: '#/components/schemas/Slide' },
          },
          createdAt: {
            type: 'string',
            format: 'date-time',
            example: '2026-01-01T00:00:00.000Z',
          },
          updatedAt: {
            type: 'string',
            format: 'date-time',
            example: '2026-01-01T00:00:00.000Z',
          },
        },
        example: projectExample,
      },
      Slide: {
        oneOf: [
          { $ref: '#/components/schemas/TitleSlide' },
          { $ref: '#/components/schemas/ContentSlide' },
        ],
        discriminator: {
          propertyName: 'type',
          mapping: {
            title: '#/components/schemas/TitleSlide',
            content: '#/components/schemas/ContentSlide',
          },
        },
      },
      TitleSlide: {
        type: 'object',
        required: ['id', 'type', 'title'],
        properties: {
          id: { type: 'string', example: 'slide-1' },
          type: { type: 'string', enum: ['title'] },
          title: { type: 'string', maxLength: 300 },
          subtitle: { type: 'string', maxLength: 500 },
        },
      },
      ContentSlide: {
        type: 'object',
        required: ['id', 'type', 'title', 'layout'],
        properties: {
          id: { type: 'string', example: 'slide-2' },
          type: { type: 'string', enum: ['content'] },
          title: { type: 'string', maxLength: 300 },
          layout: {
            type: 'string',
            enum: ['text-only', 'image-only', 'text-and-image'],
          },
          body: { type: 'string', maxLength: 20000 },
          imageUrl: {
            type: 'string',
            format: 'uri',
            maxLength: 2048,
            description: 'URL absoluta con protocolo http o https.',
          },
          imageAlt: { type: 'string', maxLength: 500 },
        },
      },
      Error: {
        type: 'object',
        required: ['error'],
        properties: {
          error: { type: 'string' },
        },
        example: { error: 'Proyecto no encontrado' },
      },
      Health: {
        type: 'object',
        required: ['ok', 'uptime'],
        properties: {
          ok: { type: 'boolean', example: true },
          uptime: {
            type: 'number',
            description: 'Segundos transcurridos desde el arranque.',
            example: 12.34,
          },
        },
      },
    },
  },
}
