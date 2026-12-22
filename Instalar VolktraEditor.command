#!/bin/bash
# VolktraEditor — instalação no macOS (dois cliques; na 1ª vez: botão direito > Abrir).
# Pode rodar de novo quando quiser: só instala o que faltar.
# Tudo dentro de { }: o bash lê o bloco inteiro antes de rodar, então uma atualização pode trocar este arquivo sem quebrar nada.
{
cd "$(dirname "$0")" || exit 1
SEM_ABRIR=0; for a in "$@"; do [ "$a" = "--sem-abrir" ] && SEM_ABRIR=1; done
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"
printf '\033]0;Instalar VolktraEditor\007'

pausar() { echo ""; read -n 1 -s -r -p " Aperte qualquer tecla para fechar..."; echo ""; }
erro() { echo ""; echo " A instalação não terminou. Veja a mensagem acima."; pausar; exit 1; }
sim() { local r; read -r -p " $1 (S/N) " r; [[ "$r" =~ ^[sS] ]]; }

echo ""
echo " =========================================================="
echo "    VolktraEditor - instalação (macOS)"
echo " =========================================================="
echo "   Pode rodar de novo quando quiser: só instala o que faltar."
echo ""

# ---------------------------------------------------------------- Node.js
node_ok() { node -v >/dev/null 2>&1; }
if ! node_ok; then
  echo " Falta o Node.js (o programa que roda o VolktraEditor)."
  if command -v brew >/dev/null 2>&1 && sim "Instalar o Node.js agora pelo Homebrew?"; then
    brew install node || erro
  elif sim "Baixar e instalar o Node.js LTS oficial agora? (vai pedir a senha do Mac)"; then
    # a versão LTS mais nova, lida da lista oficial (a lista vem da mais nova para a mais antiga)
    V=$(curl -fsSL https://nodejs.org/dist/index.json | tr '{' '\n' | grep -v '"lts":false' | grep -o '"version":"v[0-9.]*"' | head -1 | cut -d'"' -f4)
    if [ -z "$V" ]; then echo " Não consegui ver a versão do Node.js (sem internet?)."; erro; fi
    PKG="${TMPDIR:-/tmp}/node-$V.pkg"
    echo " Baixando o Node.js $V..."
    curl -fL --progress-bar -o "$PKG" "https://nodejs.org/dist/$V/node-$V.pkg" || erro
    echo " Instalando (digite a senha do Mac se ela for pedida; ela não aparece enquanto você digita)..."
    sudo installer -pkg "$PKG" -target / || erro
    rm -f "$PKG"
  fi
  if ! node_ok; then
    echo ""
    echo " Instale o Node.js LTS (o instalador .pkg para macOS) e rode este instalador de novo."
    open "https://nodejs.org/pt/download"
    pausar; exit 1
  fi
  echo " Node.js instalado. Continuando..."
  echo ""
fi
NODE_MAIOR=$(node -p "process.versions.node.split('.')[0]")
if [ "$NODE_MAIOR" -lt 20 ]; then
  echo " O Node.js deste Mac é antigo (versão $NODE_MAIOR). Instale a versão LTS em https://nodejs.org e rode este instalador de novo."
  erro
fi

# ---------------------------------------------------------------- bibliotecas
echo " [1/2] Instalando as bibliotecas (ffmpeg, Whisper, Playwright)..."
# se falhar no meio, as bibliotecas que já existiam voltam para o lugar
node motor/bibliotecas.mjs --instalar || erro
# os atalhos .command precisam da permissão de "executável" (o .zip do GitHub não guarda)
chmod +x ./*.command exemplos/*/*.command 2>/dev/null

# ---------------------------------------------------------------- conferência (fontes, placa de vídeo, atalho)
echo ""
echo " [2/2] Conferindo o computador e criando o atalho..."
node motor/instalar.mjs --sem-modelos || erro

echo ""
echo " Pronto! O resto é pela tela do programa: escolher a IA, entrar na sua conta e baixar o reconhecimento de fala."
echo " Para abrir depois: \"VolktraEditor\" na Mesa (ou \"Abrir VolktraEditor.command\")."
echo ""
# --sem-abrir = chamado por outro instalador (Kit Premium): ele continua depois daqui
[ $SEM_ABRIR -eq 1 ] && exit 0
if sim "Abrir o VolktraEditor agora?"; then bash "./Abrir VolktraEditor.command"; exit $?; fi
exit 0
}
