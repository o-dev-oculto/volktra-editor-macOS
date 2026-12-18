#!/bin/bash
# VolktraEditor — atualizar (macOS, dois cliques). Duas formas de usar:
#  - no pacote NOVO que você extraiu: pergunta onde está o VolktraEditor que você já usa e atualiza ele (seus vídeos ficam);
#  - na pasta do VolktraEditor instalado: busca a versão nova no GitHub (git, se a pasta foi clonada; senão o .zip) e atualiza.
# Tudo dentro de { }: o bash lê o bloco inteiro antes de rodar, então a atualização pode trocar este arquivo sem quebrar nada.
{
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"
printf '\033]0;Atualizar VolktraEditor\007'
if ! node -v >/dev/null 2>&1; then
  echo ""
  echo " O Node.js não está instalado. Rode primeiro o \"Instalar VolktraEditor.command\" da pasta do VolktraEditor."
  read -n 1 -s -r -p " Aperte qualquer tecla para fechar..."; echo ""
  exit 1
fi
node motor/atualizar.mjs --assistente
echo ""
read -n 1 -s -r -p " Aperte qualquer tecla para fechar..."; echo ""
exit 0
}
