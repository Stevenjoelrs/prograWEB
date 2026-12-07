# Editor de Texto con backend

Editor de diapositivas en HTML/CSS/JavaScript con un backend en **Node.js + Express** y base de datos **SQLite**. El frontend guarda una copia en `localStorage`, sincroniza automáticamente con el servidor y permite exportar/importar el documento en JSON.

Incluye todo lo necesario para desplegarlo en un servidor Linux con **Nginx** y **systemd**.

## Características

- CRUD de diapositivas en el navegador (crear, editar y borrar).
- Un documento por persona: cada navegador genera su propio identificador (sin cuentas ni contraseñas) y solo ve/edita su propio documento.
- Guardado automático con `localStorage` y sincronización con el backend.
- Si el servidor no está disponible, el documento se conserva en el navegador y se reintenta al volver la conexión o al seguir editando.
- Exportación e importación del documento en JSON.
- Migración automática de los datos que ya existían en IndexedDB (`TextEditorDB`).
- API REST mínima y validación del tamaño del documento.
- Configuración de Nginx con proxy inverso, caché y cabeceras de seguridad.
- CSS de W3Schools incluido localmente: no depende de un CDN externo.
- Servicio de systemd listo para producción.

## Estructura

```text
editor-text-js/
├── public/                    # Frontend estático
│   ├── index.html
│   ├── scripts.js
│   └── styles.css
├── src/
│   ├── app.js                 # Express, API y archivos estáticos
│   └── db.js                  # SQLite y consultas
├── deploy/
│   ├── nginx.conf             # Bloque de servidor Nginx
│   ├── editor-texto.service   # Servicio systemd
│   └── deploy.sh              # Actualización en el servidor
├── server.js                  # Punto de entrada
├── .env.example
├── pnpm-lock.yaml             # Lockfile de dependencias
├── pnpm-workspace.yaml        # Configuración de pnpm y builds permitidos
└── package.json
```

## Requisitos

- Node.js **22 o superior** (recomendado: Node 22 LTS o 24 LTS).
- **pnpm 12 o superior**. El proyecto ya no usa npm.

Instala pnpm según tu sistema:

```bash
# macOS con Homebrew
brew install pnpm

# Linux con Node 22 (Corepack viene incluido)
sudo corepack enable

# Alternativa para cualquier sistema
curl -fsSL https://get.pnpm.io/install.sh | sh -

pnpm -v   # debe ser v12 o superior
```

Node 25 y posteriores ya no incluyen Corepack; en ese caso usa Homebrew o el instalador oficial.

## Desarrollo local

```bash
pnpm install
cp .env.example .env
pnpm dev
```

Abre <http://127.0.0.1:3000>. Express sirve el frontend y la API, por lo que **no necesitas Nginx para desarrollar**.

Para producción:

```bash
pnpm start
```

### Variables de entorno

| Variable            | Valor por defecto      | Descripción                                              |
| ------------------- | ---------------------- | -------------------------------------------------------- |
| `PORT`              | `3000`                 | Puerto interno del proceso Node.                         |
| `HOST`              | `127.0.0.1`            | Interfaz de escucha. No lo expongas a Internet.          |
| `DB_PATH`           | `./data/editor.db`     | Archivo SQLite. Se crea automáticamente.                 |
| `MAX_CONTENT_BYTES` | `2097152` (2 MB)       | Tamaño máximo del documento en bytes.                    |

## API

Todas las rutas de `/api/document` requieren el encabezado `X-Owner-Id` con un
UUID (el mismo que el frontend genera y guarda en `localStorage`). Sin ese
encabezado, o con un valor que no sea un UUID válido, la API responde `400`.

| Método | Ruta             | Descripción                                  |
| ------ | ---------------- | -------------------------------------------- |
| GET    | `/api/health`    | Estado del servicio.                         |
| GET    | `/api/document`  | Devuelve `{ content, updatedAt, initialized }` del documento de ese `X-Owner-Id`. |
| PUT    | `/api/document`  | Guarda `{ content: "<p>...</p>" }` para ese `X-Owner-Id`. |

Ejemplo:

```bash
curl http://127.0.0.1:3000/api/health

OWNER_ID="$(cat /proc/sys/kernel/random/uuid)"

curl -X PUT http://127.0.0.1:3000/api/document \
  -H 'Content-Type: application/json' \
  -H "X-Owner-Id: $OWNER_ID" \
  -d '{"content":"<p>Primera diapositiva</p><hr><p>Segunda diapositiva</p>"}'

curl http://127.0.0.1:3000/api/document -H "X-Owner-Id: $OWNER_ID"
```

El contenido se guarda como HTML con las diapositivas separadas por `<hr>`.

## Identidad por persona (sin login)

No hay cuentas ni contraseñas. La primera vez que se abre la página, el
navegador genera un identificador (`crypto.randomUUID()`), lo guarda en
`localStorage` (clave `editor-texto:ownerId`) y lo envía en cada request como
`X-Owner-Id`. En SQLite, cada identificador tiene su propia fila en
`documents`, así que cada persona solo ve y guarda su propio documento.

Esto **no es autenticación real**: quien tenga ese identificador (por
ejemplo, si lo copia desde otro navegador) puede leer y escribir ese
documento. Borrar los datos del sitio en el navegador, o abrir la página en
modo incógnito o en otro dispositivo, genera un identificador nuevo y por lo
tanto un documento vacío distinto — no hay forma de recuperar el anterior
sin el identificador original.

## Persistencia

1. Al escribir, el frontend guarda de inmediato en `localStorage` (clave `editor-texto:document`).
2. Unos 700 ms después envía el documento al backend con `PUT /api/document`, identificado por `X-Owner-Id`.
3. El backend lo guarda en SQLite (`data/editor.db`), en la fila de ese `owner_id`.
4. Al abrir la página se consulta el servidor (con el mismo `X-Owner-Id`). Si hay cambios locales pendientes de sincronizar, estos tienen prioridad.
5. Si nunca se usó el backend, se intenta migrar el contenido que existía en IndexedDB.

### Exportar e importar

- **Exportar** descarga un archivo `editor-texto-AAAA-MM-DD.json` con el contenido completo.
- **Importar** reemplaza el documento actual por el contenido de un JSON exportado previamente.

## Despliegue en Ubuntu/Debian con Nginx

Supongamos:

- Dominio: `editor.example.com`
- Carpeta de la aplicación: `/var/www/editor-texto`
- Servicio: `editor-texto`

### 1. Instalar dependencias del sistema

```bash
sudo apt update
sudo apt install -y curl git nginx build-essential python3

# Node.js 22 LTS desde NodeSource
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs

node -v   # debe ser v22 o superior

# Activar pnpm con Corepack (incluido en Node 22)
sudo corepack enable
pnpm -v   # debe ser v12 o superior
```

Si tu versión de Node no incluye Corepack, instala pnpm con el instalador oficial:

```bash
curl -fsSL https://get.pnpm.io/install.sh | sh -
export PNPM_HOME="$HOME/.local/share/pnpm"
export PATH="$PNPM_HOME:$PATH"
```

`build-essential` y `python3` solo son necesarios si `better-sqlite3` no encuentra un binario precompilado para tu sistema.

### 2. Copiar la aplicación al servidor

En el servidor, crea la carpeta y asigna permisos:

```bash
sudo mkdir -p /var/www/editor-texto
sudo chown -R "$USER":www-data /var/www/editor-texto
```

Desde tu máquina local, dentro de la carpeta del proyecto:

```bash
rsync -avz --delete \
  --exclude node_modules \
  --exclude data \
  --exclude .env \
  ./ usuario@servidor:/var/www/editor-texto/
```

O bien, clona el repositorio directamente en el servidor y entra a la subcarpeta del proyecto.

Después, en el servidor:

```bash
cd /var/www/editor-texto
pnpm install --prod --frozen-lockfile
cp .env.example .env
mkdir -p data
sudo chown -R www-data:www-data data
sudo chmod -R o+rX public
```

Revisa `.env` si quieres cambiar el puerto o la ruta de la base de datos. Los valores por defecto funcionan con la configuración de Nginx incluida.

### 3. Crear el servicio systemd

```bash
sudo cp deploy/editor-texto.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now editor-texto
sudo systemctl status editor-texto
```

Comprueba que responde:

```bash
curl http://127.0.0.1:3000/api/health
```

Si hay errores, revisa los logs:

```bash
sudo journalctl -u editor-texto -f
```

### 4. Configurar Nginx

Edita el dominio en `deploy/nginx.conf`:

```bash
nano deploy/nginx.conf
# server_name editor.example.com;
```

Luego:

```bash
sudo cp deploy/nginx.conf /etc/nginx/sites-available/editor-texto
sudo ln -s /etc/nginx/sites-available/editor-texto /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx
```

Nginx sirve `public/` directamente y redirige `/api/` al proceso Node en `127.0.0.1:3000`.

### 5. DNS y HTTPS

Apunta el registro `A` de tu dominio a la IP del servidor y espera la propagación.

Después instala el certificado con Certbot:

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d editor.example.com
```

Certbot modifica la configuración de Nginx y renueva el certificado automáticamente.

### 6. Firewall

```bash
sudo ufw allow 'Nginx Full'
sudo ufw allow OpenSSH
sudo ufw enable
sudo ufw status
```

El puerto `3000` **no** debe abrirse: solo Nginx debe acceder a Node a través de `127.0.0.1`.

### 7. Actualizaciones

Cuando cambies el código:

```bash
cd /var/www/editor-texto
# git pull  (o vuelve a usar rsync)
pnpm install --prod --frozen-lockfile
sudo systemctl restart editor-texto
```

También puedes usar el script incluido:

```bash
./deploy/deploy.sh
```

## Copias de seguridad

La base de datos es un único archivo SQLite en `data/editor.db` (con `editor.db-wal` y `editor.db-shm` mientras el servicio está activo). Para una copia consistente usa el comando `.backup`:

```bash
sudo apt install -y sqlite3
sudo -u www-data sqlite3 /var/www/editor-texto/data/editor.db \
  ".backup '/var/backups/editor-texto-$(date +%F).db'"
```

Ejemplo de cron diario a las 3:00:

```cron
0 3 * * * www-data sqlite3 /var/www/editor-texto/data/editor.db ".backup '/var/backups/editor-texto-$(date +\%F).db'"
```

Asegúrate de crear `/var/backups` y de que `www-data` tenga permisos de escritura.

## Seguridad

- El editor separa un documento por persona mediante `X-Owner-Id` (ver "Identidad por persona"), pero **no es autenticación real**: no hay contraseña, y cualquiera que conozca o copie ese identificador puede leer y modificar ese documento.
- Para un despliegue público donde eso importe, se recomienda agregar un sistema de usuarios real con contraseña, o al menos proteger el sitio con autenticación básica de Nginx (las líneas comentadas en `deploy/nginx.conf`).
- Mantén `HOST=127.0.0.1` para que Node no sea accesible directamente desde Internet.
- Usa HTTPS siempre.
- pnpm bloquea por defecto los scripts de instalación de dependencias. Solo `better-sqlite3` está autorizado explícitamente en `pnpm-workspace.yaml`.
- El contenido se renderiza como HTML dentro del editor. La CSP configurada bloquea scripts inline, pero si el sitio será público y multiusuario, conviene sanitizar el HTML en el backend (por ejemplo con `sanitize-html`) o agregar autenticación.

## Solución de problemas

| Problema | Solución |
| -------- | -------- |
| `502 Bad Gateway` en Nginx | Comprueba `sudo systemctl status editor-texto` y que Node escuche en `127.0.0.1:3000`. |
| `EACCES` al abrir la base de datos | `sudo chown -R www-data:www-data /var/www/editor-texto/data`. |
| Error al instalar `better-sqlite3` | Instala `build-essential` y `python3`, luego ejecuta `pnpm rebuild better-sqlite3`. |
| pnpm bloquea un script de build | Revisa `allowBuilds` en `pnpm-workspace.yaml` y autoriza solo el paquete necesario. |
| La página carga pero no guarda | Revisa la pestaña Network del navegador y `sudo journalctl -u editor-texto -f`. |
| `413 Payload Too Large` | El documento supera `MAX_CONTENT_BYTES` o `client_max_body_size` en Nginx. |
| Cambios no visibles tras actualizar | Recarga forzada del navegador; Nginx cachea CSS/JS durante 1 hora. |

## Scripts disponibles

| Comando       | Descripción                                      |
| ------------- | ------------------------------------------------ |
| `pnpm start`  | Inicia el servidor en modo producción.            |
| `pnpm dev`    | Inicia el servidor con recarga automática.        |
| `./deploy/deploy.sh` | Instala dependencias y reinicia el servicio. |
