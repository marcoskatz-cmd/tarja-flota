#!/usr/bin/env bash
# DESDE EL 7-dic-2026 ESTE SCRIPT NO PUBLICA NADA.
#
# El backend de la tarja corre en la plataforma nueva (Vercel + Neon), repo `ingeco-plataforma`,
# carpeta `sistemas/tarjas`. En Google quedó solo lo de la carpeta `google/` de este repo
# (reenvío a la plataforma + ayudante de Drive para las fotos + satélite que copia los partes
# a PARTES DIARIOS).
#
# Si desde acá se hiciera `clasp push` de `apps-script/`, se pisaría esa pieza con el backend
# viejo y la tarja quedaría atendiendo con datos congelados. Por eso este script se niega.
#
# - Cambiar la lógica de la tarja: en `ingeco-plataforma/sistemas/tarjas` (ver `docs/publicar.md` de ese repo).
# - Volver atrás al backend viejo (emergencia): ver "Vuelta atrás" en el README.
echo "Este deploy está deshabilitado: el backend de la tarja vive en ingeco-plataforma/sistemas/tarjas." >&2
echo "Leé el comentario de este archivo y el README antes de tocar el Apps Script." >&2
exit 1
