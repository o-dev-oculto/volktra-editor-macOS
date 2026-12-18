#!/bin/bash
# Gera o vídeo de exemplo "animado" (estilo Explicativo) e abre no player do Mac.
cd "$(dirname "$0")/../.." || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"
echo "Gerando o vídeo de exemplo \"animado\" (alguns minutos)..."
if ! node motor/animado.mjs --pasta exemplos/animado; then
  read -n 1 -s -r -p " Aperte qualquer tecla para fechar..."; echo ""
  exit 1
fi
open "exemplos/animado/video_editado.mp4"
