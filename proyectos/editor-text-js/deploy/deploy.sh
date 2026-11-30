#!/usr/bin/env bash
#
# Actualiza la aplicación en el servidor y reinicia el servicio.
#
# Uso:
#   APP_DIR=/var/www/editor-texto SERVICE_NAME=editor-texto ./deploy/deploy.sh
#
set -euo pipefail

APP_DIR="${APP_DIR:-/var/www/editor-texto}"
SERVICE_NAME="${SERVICE_NAME:-editor-texto}"

if [ ! -f "$APP_DIR/pnpm-lock.yaml" ]; then
    echo "No se encontró $APP_DIR/pnpm-lock.yaml" >&2
    exit 1
fi

if ! command -v pnpm >/dev/null 2>&1; then
    # El instalador oficial de pnpm lo deja en ~/.local/share/pnpm.
    if [ -x "$HOME/.local/share/pnpm/pnpm" ]; then
        export PNPM_HOME="$HOME/.local/share/pnpm"
        export PATH="$PNPM_HOME:$PATH"
    else
        echo "pnpm no está instalado o no está en el PATH" >&2
        exit 1
    fi
fi

cd "$APP_DIR"

echo "==> Instalando dependencias de producción"
pnpm install --prod --frozen-lockfile

echo "==> Preparando carpeta de datos"
mkdir -p data
sudo chown -R www-data:www-data data

echo "==> Reiniciando $SERVICE_NAME"
sudo systemctl restart "$SERVICE_NAME"
sudo systemctl --no-pager --lines=20 status "$SERVICE_NAME"

echo "==> Listo"
