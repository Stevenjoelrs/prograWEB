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

if [ ! -f "$APP_DIR/package-lock.json" ]; then
    echo "No se encontró $APP_DIR/package-lock.json" >&2
    exit 1
fi

cd "$APP_DIR"

echo "==> Instalando dependencias de producción"
npm ci --omit=dev

echo "==> Preparando carpeta de datos"
mkdir -p data
sudo chown -R www-data:www-data data

echo "==> Reiniciando $SERVICE_NAME"
sudo systemctl restart "$SERVICE_NAME"
sudo systemctl --no-pager --lines=20 status "$SERVICE_NAME"

echo "==> Listo"
