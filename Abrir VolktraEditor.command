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

if ! node -v >/dev/null 2>&1; then
  T="Falta o Node.js, o programa que roda o VolktraEditor. Instalar agora?"
  if [ $SEM_TERMINAL -eq 1 ]; then
    # o instalador abre no Terminal
    osascript -e "display dialog \"$T\" buttons {\"Agora não\", \"Instalar\"} default button 2 cancel button 1 with title \"VolktraEditor\"" >/dev/null 2>&1 && open "./Instalar VolktraEditor.command"
  else
    read -r -p " $T (S/N) " r; [[ "$r" =~ ^[sS] ]] && exec bash "./Instalar VolktraEditor.command"
  fi
  exit 1
fi

# atualização que ficou pela metade ou biblioteca faltando: conserta mostrando o andamento e já abre o programa (sai com 10)
node motor/oficina.mjs --se-precisar --janela
[ $? -eq 10 ] && exit 0

# abre como programa: o servidor roda separado e fecha junto com a janela (registro em ~/Library/Application Support/VolktraEditor/servidor.log)
node interface/servidor.mjs --janela
codigo=$?
if [ $codigo -ne 0 ]; then avisar "O VolktraEditor não abriu (código $codigo). Veja o registro em ~/Library/Application Support/VolktraEditor/servidor.log"; exit $codigo; fi
[ $SEM_TERMINAL -eq 0 ] && echo " VolktraEditor aberto. Pode fechar esta janela do Terminal."
exit 0
}
