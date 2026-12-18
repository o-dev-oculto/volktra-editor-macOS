#!/bin/bash
# VolktraEditor — abre o programa no macOS (dois cliques). O VolktraEditor.app da Mesa chama este arquivo com --sem-terminal.
# Tudo dentro de { }: o bash lê o bloco inteiro antes de rodar, então a atualização pode trocar este arquivo sem quebrar nada.
{
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"
SEM_TERMINAL=0; [ "$1" = "--sem-terminal" ] && SEM_TERMINAL=1
DADOS="$HOME/Library/Application Support/VolktraEditor"

avisar() {
  if [ $SEM_TERMINAL -eq 1 ]; then
    osascript -e "display dialog \"$1\" buttons {\"OK\"} default button 1 with title \"VolktraEditor\" with icon caution" >/dev/null 2>&1
  else
    echo ""; echo " $1"; echo ""; read -n 1 -s -r -p " Aperte qualquer tecla para fechar..."; echo ""
  fi
}

if ! node -v >/dev/null 2>&1 || [ ! -d node_modules/ffmpeg-static ]; then
  avisar "O VolktraEditor ainda não foi instalado neste Mac. Dê dois cliques em Instalar VolktraEditor.command (na pasta do VolktraEditor) e depois abra de novo."
  exit 1
fi

# atualização confirmada na tela que ainda não foi aplicada (ou que parou no meio): aplica antes de abrir
if [ -f "$DADOS/atualizacao/aplicar.json" ] || [ -f "$DADOS/atualizacao/aplicando.json" ]; then node motor/atualizar.mjs --aplicar; fi

# abre como programa: o servidor roda separado e fecha junto com a janela (registro em ~/Library/Application Support/VolktraEditor/servidor.log)
node interface/servidor.mjs --janela
codigo=$?
if [ $codigo -ne 0 ]; then avisar "O VolktraEditor não abriu (código $codigo). Veja o registro em ~/Library/Application Support/VolktraEditor/servidor.log"; exit $codigo; fi
[ $SEM_TERMINAL -eq 0 ] && echo " VolktraEditor aberto. Pode fechar esta janela do Terminal."
exit 0
}
