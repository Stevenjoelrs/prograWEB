# Integrantes
- Steven Joel Ramos Salazar
- Jhosua Alejandro Bustillos Calderon

# webTDD · Editor de presentaciones

Aplicación web full-stack para crear, editar, organizar y presentar diapositivas.
El frontend es **tablet-first**: la base visual parte de 768 px de ancho y en
teléfonos se acepta la vista de tablet como mínimo funcional.

Los proyectos se guardan en un backend Node/Express con SQLite. El navegador
mantiene además una copia en IndexedDB para abrir la biblioteca sin conexión y
reintentar los cambios pendientes cuando vuelve la red.

## Stack

- React 19 + TypeScript
- Vite
- Tailwind CSS v4
- Node.js + Express + SQLite (`better-sqlite3`)
- IndexedDB como caché local y cola de operaciones pendientes
- Jest + React Testing Library + `fake-indexeddb`
- `node:test` para las pruebas de la API
- Nginx + systemd para producción
- **pnpm** como único gestor de paquetes

## Comandos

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

## Arquitectura

Se usa MVC con inversión de dependencias. Los controladores dependen de
interfaces, no de implementaciones concretas:

```text
.
├── server/                 API Express + SQLite
│   ├── app.js              rutas, validación, estáticos y errores
│   ├── db.js               esquema y conexión SQLite
│   ├── index.js            arranque y apagado ordenado
│   ├── openapi.js          contrato OpenAPI para Swagger UI
│   ├── projects.js         adaptador SQLite del agregado Project
│   └── validation.js       validación y normalización de entrada
├── src/
│   ├── models/             contratos e interfaces (Project, Slide, ports)
│   ├── infrastructure/     IndexedDB, HTTP, repositorio sincronizado, exportador
│   ├── controllers/        hooks con la lógica de negocio
│   ├── views/              componentes presentacionales y contenedores
│   └── tests/              pruebas unitarias e integración
├── deploy/                 Nginx, systemd y script de despliegue
└── data/                   base SQLite local (ignorada por git)
```

El puerto `IProjectRepository` permite sustituir el almacenamiento sin tocar
controladores ni vistas:

- `HttpProjectRepository`: habla con la API REST.
- `IndexedDbProjectRepository`: guarda la caché local y la cola `pending`.
- `SyncedProjectRepository`: coordina ambos. El servidor es la fuente principal;
  IndexedDB es la copia de respaldo.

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

La estrategia es **last-write-wins**: no hay resolución de conflictos entre
varios usuarios editando el mismo proyecto. El servidor siempre prevalece al
reconectar.

## API

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/health` | Estado del servicio |
| `GET` | `/api/projects` | Lista de proyectos, del más reciente al más antiguo |
| `GET` | `/api/projects/:id` | Proyecto completo o `404` |
| `PUT` | `/api/projects/:id` | Crea o reemplaza el proyecto completo |
| `DELETE` | `/api/projects/:id` | Elimina el proyecto (idempotente) |

La API valida el agregado completo antes de escribir: nombre obligatorio, fechas
ISO, primera diapositiva de tipo `title`, layouts conocidos, URLs de imagen
`http`/`https`, máximo 200 diapositivas y cuerpo JSON de 2 MB por defecto. Los
campos desconocidos no se guardan.

### Documentación interactiva

Con el backend levantado, Swagger UI está disponible en:

- Desarrollo: `http://127.0.0.1:3000/api/docs`
- Producción (a través de Nginx): `http://localhost/api/docs`

El contrato OpenAPI 3.0 se publica en `/api/openapi.json`. Desde Swagger UI se
puede probar el CRUD completo con **Try it out**: listar, consultar, guardar
(upsert con `PUT`) y eliminar proyectos. El ejemplo de `PUT` usa el id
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

## Despliegue en producción

La configuración incluida asume Debian/Ubuntu, Nginx y systemd. El backend
escucha en `127.0.0.1:3000`; Nginx sirve `dist/` y proxyfica `/api/`.

### 1. Preparar el servidor

```bash
sudo apt update
sudo apt install -y nginx python3 make g++ curl
```

Instalar Node.js 22 LTS y pnpm (por ejemplo con NodeSource y Corepack). El
módulo nativo `better-sqlite3` se compila durante `pnpm install`, por eso hacen
falta `python3`, `make` y `g++`.

```bash
sudo adduser --system --group --home /opt/webtdd webtdd
sudo mkdir -p /opt/webtdd /var/www/webtdd
sudo install -d -o webtdd -g webtdd /opt/webtdd/data
sudo chown -R webtdd:webtdd /opt/webtdd /var/www/webtdd
```

Copiar el proyecto a `/opt/webtdd`, entrar como el usuario del servicio y
preparar el entorno:

```bash
cd /opt/webtdd
cp .env.example .env
pnpm install --frozen-lockfile
pnpm build
```

### 2. Variables de entorno

| Variable | Valor por defecto | Descripción |
| --- | --- | --- |
| `PORT` | `3000` | Puerto interno del backend |
| `HOST` | `127.0.0.1` | Interfaz de escucha; no exponer Node directamente |
| `DB_PATH` | `./data/webtdd.db` | Ruta del archivo SQLite |
| `MAX_BODY` | `2mb` | Límite del JSON de cada proyecto |

### 3. Nginx

```bash
sudo cp deploy/nginx.conf /etc/nginx/sites-available/webtdd
sudo ln -s /etc/nginx/sites-available/webtdd /etc/nginx/sites-enabled/webtdd
sudo nginx -t
sudo systemctl reload nginx
```

Ajustar `server_name` y el `root` si se usa otra ruta. Para HTTPS, ejecutar
Certbot (`sudo certbot --nginx`) y dejar que añada el bloque TLS.

### 4. systemd

```bash
sudo cp deploy/webtdd.service /etc/systemd/system/webtdd.service
sudo systemctl daemon-reload
sudo systemctl enable --now webtdd
sudo systemctl status webtdd
```

El unit usa `/usr/bin/node`. Si Node está instalado con nvm, cambiar
`ExecStart` por la ruta absoluta que devuelve `which node` para ese usuario.
El proceso solo escribe en `/opt/webtdd/data`.

### 5. Despliegues posteriores

```bash
cd /opt/webtdd
APP_DIR=/opt/webtdd WEB_ROOT=/var/www/webtdd ./deploy/deploy.sh
```

El script instala dependencias, ejecuta las pruebas, compila, publica `dist/`,
elimina dependencias de desarrollo y reinicia el servicio. Usar
`SKIP_TESTS=1` para omitir la suite. El usuario que lo ejecuta necesita permiso
para `sudo systemctl restart webtdd` y escritura en `WEB_ROOT`.

### 6. Comprobaciones y respaldos

```bash
curl http://127.0.0.1:3000/api/health
curl http://localhost/api/health
journalctl -u webtdd -f
```

La API no incluye autenticación: si el servidor es público, protege `/api/`
con autenticación básica de Nginx, una VPN o una capa equivalente. El frontend
y la API deben servirse por el mismo origen para que las cookies y la política
CSP sigan siendo simples.

La base usa WAL. Para respaldarla de forma consistente, usar la copia en línea
de SQLite o detener el servicio antes de copiar los archivos:

```bash
sudo -u webtdd sqlite3 /opt/webtdd/data/webtdd.db ".backup '/tmp/webtdd.db'"
```

## Estado del proyecto

- [x] Fase 1: setup, arquitectura base y modelos
- [x] Fase 2: TDD, IndexedDB y controlador de proyectos
- [x] Fase 3: componentes UI, layouts y modos edición/presentación
- [ ] HU-04: copiar y mover diapositivas entre proyectos
- [x] Fase 4: backend, caché offline, exportación HTML/PDF y despliegue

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
