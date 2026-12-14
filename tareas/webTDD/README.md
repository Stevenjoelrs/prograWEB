# Integrantes
- Steven Joel Ramos Salazar
- Jhosua Alejandro Bustillos Calderon

# Deploy
https://webtdd.oukencore.com

# webTDD · Editor de presentaciones

Aplicación web full-stack para crear, editar, organizar y presentar diapositivas.
El acceso está protegido con cuentas de usuario: cada persona ve únicamente su
propia biblioteca. El frontend es **tablet-first**: la base visual parte de
768 px de ancho y en teléfonos se acepta la vista de tablet como mínimo
funcional.

Los proyectos se guardan en un backend Node/Express con SQLite. El navegador
mantiene además una copia en IndexedDB para abrir la biblioteca sin conexión y
reintentar los cambios pendientes cuando vuelve la red. La copia local es por
usuario, así que dos cuentas del mismo navegador nunca comparten proyectos.

## Instalación y ejecución local

### Requisitos

| Herramienta | Versión | Cómo obtenerla |
| --- | --- | --- |
| Node.js | 22 LTS o superior (probado en 24) | `nvm install 22` o el instalador de nodejs.org |
| pnpm | 12.4.2 (lo fija `packageManager`) | `corepack enable && corepack prepare pnpm@12.4.2 --activate` |
| Compilador C++ | `python3`, `make`, `g++` | Solo si `better-sqlite3` no encuentra un binario precompilado |

En Debian/Ubuntu: `sudo apt install -y python3 make g++`.

### Instalación

```bash
cd prograWEB/tareas/webTDD
pnpm install
cp .env.example .env
openssl rand -base64 32     # pegar el resultado en JWT_SECRET
```

`JWT_SECRET` es obligatorio: sin él el servidor no arranca. La base
`data/webtdd.db` se crea sola en el primer arranque y no hay migraciones que
ejecutar. El archivo `.env` nunca se versiona.

### Comandos

```bash
pnpm install
pnpm dev            # frontend en http://localhost:5173
pnpm dev:api        # API en http://127.0.0.1:3000
pnpm dev:full       # frontend + API a la vez
pnpm build
pnpm start          # sirve dist/ y la API desde Node
pnpm test           # Jest + pruebas de la API
pnpm test:api
pnpm test:watch
pnpm test:coverage
pnpm lint
pnpm typecheck
pnpm typecheck:test
```

En desarrollo, Vite proxyfica `/api` a `http://127.0.0.1:3000`. Por eso
`pnpm dev` necesita la API levantada (`pnpm dev:full` hace ambas cosas).

### Primer uso

```bash
pnpm dev:full
```

Abrir `http://localhost:5173`: la primera pantalla es el login, donde hay que
crear una cuenta con un correo y una contraseña de 8 a 200 caracteres. La sesión
se guarda en `localStorage` y caduca a los 7 días.

Si pnpm avisa de builds nativos bloqueados, ejecutar `pnpm approve-builds` y
aceptar `better-sqlite3` (el `pnpm-workspace.yaml` ya lo permite por defecto).

## Stack

- React 19 + TypeScript
- Vite
- Tailwind CSS v4
- Node.js + Express + SQLite (`better-sqlite3`)
- Autenticación con JWT (`jsonwebtoken`) y contraseñas con `scrypt`
- IndexedDB como caché local y cola de operaciones pendientes
- Jest + React Testing Library + `fake-indexeddb`
- `node:test` para las pruebas de la API
- **pnpm** como único gestor de paquetes

## Arquitectura

Se usa MVC con inversión de dependencias. Los controladores dependen de
interfaces, no de implementaciones concretas:

```text
.
├── server/                 API Express + SQLite
│   ├── app.js              rutas, validación, estáticos y errores
│   ├── auth.js             firma y verificación de JWT, middleware Bearer
│   ├── db.js               esquema y conexión SQLite
│   ├── index.js            arranque y apagado ordenado
│   ├── openapi.js          contrato OpenAPI para Swagger UI
│   ├── projects.js         adaptador SQLite del agregado Project
│   ├── users.js            registro, login y hashing con scrypt
│   └── validation.js       validación y normalización de entrada
├── src/
│   ├── models/             contratos e interfaces (Project, Slide, Auth, ports)
│   ├── infrastructure/     IndexedDB, HTTP, auth, repositorio sincronizado, exportador
│   ├── controllers/        hooks con la lógica de negocio
│   ├── views/              login, componentes presentacionales y contenedores
│   └── tests/              pruebas unitarias e integración
├── deploy/                 Nginx, systemd y script de despliegue
└── data/                   base SQLite local (ignorada por git)
```

El puerto `IProjectRepository` permite sustituir el almacenamiento sin tocar
controladores ni vistas:

- `HttpProjectRepository`: habla con la API REST y añade el token Bearer.
- `IndexedDbProjectRepository`: guarda la caché local y la cola `pending`.
- `SyncedProjectRepository`: coordina ambos. El servidor es la fuente principal;
  IndexedDB es la copia de respaldo.

`AuthClient` encapsula `/api/auth`. `tokenStorage` guarda token y usuario en
`localStorage`, y `AuthView` es la pantalla de entrada.

`IProjectExporter` define la exportación. `HtmlProjectExporter` genera un HTML
autónomo y abre la impresión del navegador para guardar como PDF.

## Persistencia y sincronización

Al iniciar la aplicación, `SyncedProjectRepository`:

1. Abre IndexedDB.
2. Comprueba la salud de la API.
3. Si el servidor está vacío y hay proyectos solo en el navegador, los migra.
4. Reintenta las operaciones pendientes de sesiones anteriores.
5. Reemplaza la caché local por la lista completa del servidor.

Si el servidor no responde, la biblioteca se carga desde IndexedDB. Al guardar,
primero se escribe la copia local y después se envía al servidor. Si el envío
falla por red o por un error 5xx, el cambio queda en la cola `pending`, se
muestra un aviso y se reintenta en la siguiente apertura. Las eliminaciones
funcionan igual. Si la API responde con un 4xx, se muestra el mensaje real de
validación y se revierte la copia local, porque reintentar la misma petición no
la arreglaría.

Un `401` no es un fallo de red: la credencial ya no sirve. En ese caso el
repositorio propaga el error en lugar de leer la caché, conserva las operaciones
pendientes y la aplicación vuelve al login. Así una sesión expirada no borra
trabajo sin guardar.

Cada usuario usa su propia base local (`webtdd-<id-de-usuario>`) y su propia
clave de migración (`webtdd:backend-migration:webtdd-<id>`). La caché anterior
sin cuenta no se migra automáticamente.

La estrategia es **last-write-wins**: no hay resolución de conflictos entre
varias pestañas o dispositivos de la misma cuenta. El servidor siempre prevalece
al reconectar. Cada proyecto pertenece a un único usuario; todavía no se puede
compartir ni colaborar en la misma presentación.

## Autenticación

- **Registro** (`POST /api/auth/register`): correo y contraseña de 8 a 200
  caracteres. El correo se normaliza y es único; un duplicado responde `409`.
  La contraseña se guarda como hash `scrypt` con sal; nunca en claro.
- **Login** (`POST /api/auth/login`): devuelve `401` con un mensaje genérico
  tanto si el correo no existe como si la contraseña es incorrecta.
- **Token**: JWT firmado con `JWT_SECRET`, con el id del usuario en `sub` y una
  duración de 7 días (`JWT_EXPIRES_IN`). Solo lleva el correo como dato público.
- **Sesión en el navegador**: token y usuario en `localStorage`
  (`webtdd:token`, `webtdd:user`). La contraseña nunca se guarda.
- **Arranque**: si hay token guardado, se valida con `GET /api/auth/me` antes de
  mostrar la biblioteca. Un `200` abre la app; un `401` limpia la sesión y vuelve
  al login; un error de red conserva la sesión para trabajar con la caché local.
- **Logout**: elimina token y usuario del navegador, cierra IndexedDB y vuelve al
  login. El token no se revoca en el servidor (ver limitaciones).
- **Protección**: `/api/projects` y `/api/auth/me` exigen `Authorization: Bearer
  <token>`. `/api/health`, `/api/openapi.json`, `/api/docs` y las rutas de
  registro y login son públicas.
- **Aislamiento**: la tabla intermedia `user_project` relaciona usuarios con
  proyectos. Todas las consultas se filtran por el dueño del token, así que
  adivinar un id ajeno devuelve `404`.

El login es la primera pantalla: reutiliza el lenguaje visual de la app (fondo
negro, tipografía Inter, acento rojo, bordes rectos y botones de 44 px) y
permite alternar entre iniciar sesión y crear cuenta.

## API

| Método | Ruta | Descripción |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Crea la cuenta y devuelve token y usuario |
| `POST` | `/api/auth/login` | Verifica credenciales y devuelve token y usuario |
| `GET` | `/api/auth/me` | Usuario del token (requiere Bearer) |
| `GET` | `/api/health` | Estado del servicio |
| `GET` | `/api/projects` | Proyectos del usuario, del más reciente al más antiguo |
| `GET` | `/api/projects/:id` | Proyecto completo o `404` (requiere Bearer) |
| `PUT` | `/api/projects/:id` | Crea o reemplaza el proyecto completo (requiere Bearer) |
| `DELETE` | `/api/projects/:id` | Elimina el proyecto, idempotente (requiere Bearer) |

La API valida el agregado completo antes de escribir: nombre obligatorio, fechas
ISO, primera diapositiva de tipo `title`, layouts conocidos, URLs de imagen
`http`/`https`, máximo 200 diapositivas y cuerpo JSON de 2 MB por defecto. Los
campos desconocidos no se guardan.

### Documentación interactiva

Con el backend levantado, Swagger UI está disponible en:

- Desarrollo: `http://127.0.0.1:3000/api/docs`
- Producción (a través de Nginx): `http://localhost/api/docs`

El contrato OpenAPI 3.0 se publica en `/api/openapi.json` e incluye el esquema
de seguridad `bearerAuth`. Desde Swagger UI se puede probar todo con **Try it
out**: primero `POST /auth/register` o `POST /auth/login`, copiar el `token` de
la respuesta, pulsar **Authorize** e introducirlo, y después listar, consultar,
guardar (upsert con `PUT`) y eliminar proyectos. El ejemplo de `PUT` usa el id
`demo-project`; si se cambia el id del cuerpo, hay que cambiar también el de la
URL.

## Exportación

- **HTML**: descarga un documento autónomo con estilos propios y una diapositiva
  por página. El contenido se escapa para evitar inyección de HTML y las
  imágenes remotas se referencian por URL.
- **PDF**: abre una ventana con el mismo documento y lanza el diálogo de
  impresión. Se elige «Guardar como PDF». El navegador debe permitir la ventana
  emergente; si la bloquea, la interfaz muestra el error.

Si hay cambios sin guardar, se pide confirmación y se exporta la última versión
persistida.

## Despliegue

La aplicación está desplegada en **https://webtdd.oukencore.com**, en un servidor propio sobre **AWS EC2**.

- **Servidor:** instancia EC2 (t3.micro, Debian 13) con IP elástica, para que la dirección no
  cambie al reiniciar. El acceso administrativo es por SSH con llave y limitado a una IP.
- **Aplicación:** Node.js 24 con pnpm. El backend Express escucha solo en `127.0.0.1:3000` y
  también sirve el frontend compilado. Corre como servicio de **systemd** con un usuario sin privilegios,
  de modo que arranca con la máquina y se reinicia solo si falla.
- **Nginx** es el único punto de entrada público: recibe el tráfico en los puertos 80 y 443 y lo reenvía a Express, además de limitar los intentos sobre `/api/auth/`.
- **HTTPS:** el certificado lo emite y lo firma **Certbot (Let's Encrypt)**, con redirección automática de HTTP a HTTPS.
- **Dominio:** el subdominio `webtdd` pertenece a un dominio **prestado**, cuyo DNS se gestiona en **Cloudflare** y apunta a la IP del servidor.
- **Datos y secretos:** la base SQLite y el archivo de entorno (con `JWT_SECRET`) viven fuera del repositorio y con permisos restringidos.
  El frontend se compila en la máquina de desarrollo y se sube ya construido, porque la instancia es pequeña (1 GiB de RAM).

La API exige `Authorization: Bearer` en `/api/projects` y `/api/auth/me`.
`JWT_SECRET` es obligatorio: generar uno propio por entorno con
`openssl rand -base64 32` y no versionarlo. Como el token viaja en cada
petición, servir la aplicación por HTTPS. CORS está cerrado por defecto
(`CORS_ORIGIN` vacío) porque Nginx publica frontend y API desde el mismo
origen; solo se abre si el navegador llama a la API directamente.

Limitaciones conocidas: no hay refresh tokens, revocación de sesión ni
recuperación de contraseña. El logout limpia el token del navegador, pero no lo
invalida en el servidor hasta que expira. Para un despliegue público conviene
añadir rate limiting en `/api/auth/*` y HTTPS obligatorio.

La base usa WAL. Para respaldarla de forma consistente, usar la copia en línea
de SQLite o detener el servicio antes de copiar los archivos:

```bash
sudo -u webtdd sqlite3 /opt/webtdd/data/webtdd.db ".backup '/tmp/webtdd.db'"
```

## Estado del proyecto

- [x] Fase 1: setup, arquitectura base y modelos
- [x] Fase 2: TDD, IndexedDB y controlador de proyectos
- [x] Fase 3: componentes UI, layouts y modos edición/presentación
- [x] Fase 4: backend, caché offline, exportación HTML/PDF y despliegue
- [x] Fase 5: autenticación con JWT, biblioteca por usuario y login

## Fase 2

`IndexedDbProjectRepository` implementa el puerto existente, abre la base al
necesitarla y confirma los guardados al completar la transacción. Su método
`close()` libera la conexión; también la libera ante cambios de versión. La
versión 2 añade el almacén `pending` para la cola de sincronización.

`useProjectController(repository)` recibe una instancia estable del repositorio.
Expone proyectos ordenados por última actualización, selección, carga y errores,
además de creación con portada, actualización y eliminación. Las operaciones
fallidas rechazan su promesa y conservan el estado anterior.

Las pruebas se ejecutaron primero en rojo y luego en verde por módulo. Cubren
el contrato con un repositorio en memoria, IndexedDB con `fake-indexeddb` y
la integración de ambos módulos bajo `StrictMode`, incluida la reapertura.

## Fase 3

La página conecta `useProjectController` e IndexedDB con la biblioteca de
proyectos, su creación y eliminación. `useSlideController` permite agregar,
seleccionar, editar y eliminar diapositivas; la portada se conserva siempre.

El editor y el modo de presentación reutilizan `Button`, `SlideRenderer`,
`HeaderFooter` y los tres layouts existentes. El diseño parte de tablet
(768 px): negro predominante, superficies blancas y acentos rojos, sin hover,
sombras, degradados ni animaciones. Los botones tienen un alto mínimo de 44 px.

La vista previa refleja el borrador. **Guardar cambios** persiste la edición;
si falla, el formulario conserva el contenido y permite reintentar. Se pide
confirmación antes de abandonar cambios o eliminar datos.

**Presentar** solicita pantalla completa cuando el navegador lo permite.
Se navega con botones táctiles o flechas izquierda/derecha y se sale con
Escape o **Salir de presentación**. Las imágenes se referencian mediante URL
HTTP/HTTPS; las imágenes remotas requieren conexión para cargarse.

## Fase 4

El backend Express guarda el agregado completo en SQLite mediante upsert. La
validación normaliza el proyecto y rechaza datos inválidos antes de escribir.
Las pruebas de la API usan SQLite en memoria y comprueban CRUD, orden,
validación, errores de JSON y persistencia entre reinicios. El contrato OpenAPI
se publica en `/api/openapi.json` y Swagger UI permite probar el CRUD desde
`/api/docs`.

El frontend usa `SyncedProjectRepository`: servidor como fuente principal,
IndexedDB como caché y cola de reintentos. La migración inicial sube los
proyectos que solo existían en el navegador cuando el servidor está vacío.

La exportación HTML/PDF reutiliza el modelo del proyecto y genera un documento
independiente de React. Nginx sirve el frontend compilado y proxyfica la API;
systemd mantiene el proceso Node y el script de despliegue automatiza la
publicación.

## Fase 5

La API incorpora cuentas propias. El esquema añade `users` (correo único y hash
`scrypt` con sal) y la tabla intermedia `user_project`, que relaciona cada
proyecto con su dueño. `POST /api/auth/register` crea la cuenta,
`POST /api/auth/login` verifica las credenciales y `GET /api/auth/me` devuelve
el usuario del token. Todas las rutas de proyectos pasan por `requireAuth` y
filtran por el dueño, así que cada cuenta ve solo su biblioteca.

El frontend antepone el login a la aplicación. `AuthClient` habla con
`/api/auth`, `tokenStorage` guarda token y usuario en `localStorage`, y
`HttpProjectRepository` añade `Authorization: Bearer` en cada petición. Al
arrancar con un token guardado, `App` lo valida contra `/api/auth/me`: si es
válido abre la biblioteca, si el servidor responde `401` limpia la sesión y si
falla la red conserva la sesión para el modo offline.

`IndexedDbProjectRepository` recibe el nombre de la base y la app usa
`webtdd-<id-de-usuario>`. La clave de migración también es por base, de modo que
una cuenta no marca como migrada la caché de otra. Un `401` en cualquier punto
de la sincronización se propaga: no cae a la caché, no descarta operaciones
pendientes y la app cierra la sesión.
