#!/usr/bin/env bash
#
# Despliegue de webTDD en un servidor con Nginx y systemd.
#
# Uso:
#   APP_DIR=/opt/webtdd WEB_ROOT=/var/www/webtdd ./deploy/deploy.sh
#
# El usuario que ejecuta el script debe poder escribir en APP_DIR y WEB_ROOT,
# y tener permiso para reiniciar el servicio (sudo sin contraseña o ejecutar
# el script con sudo conservando las variables).
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/webtdd}"
WEB_ROOT="${WEB_ROOT:-/var/www/webtdd}"
SERVICE="${SERVICE:-webtdd}"

cd "$APP_DIR"

echo "==> Instalando dependencias"
pnpm install --frozen-lockfile

if [[ "${SKIP_TESTS:-0}" != "1" ]]; then
  echo "==> Ejecutando pruebas"
  pnpm test
fi

echo "==> Compilando frontend"
pnpm build

echo "==> Publicando frontend en $WEB_ROOT/dist"
install -d -m 755 "$WEB_ROOT"
rm -rf "$WEB_ROOT/dist"
cp -R "$APP_DIR/dist" "$WEB_ROOT/dist"

echo "==> Eliminando dependencias de desarrollo"
pnpm install --prod --frozen-lockfile

echo "==> Reiniciando $SERVICE"
sudo systemctl restart "$SERVICE"
sudo systemctl --no-pager --lines=0 status "$SERVICE"

echo "==> Despliegue completado"
