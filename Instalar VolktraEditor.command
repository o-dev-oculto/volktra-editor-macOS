#!/bin/bash
# VolktraEditor — instalação no macOS (dois cliques; na 1ª vez: botão direito > Abrir).
# Pode rodar de novo quando quiser: só instala o que faltar.
# Tudo dentro de { }: o bash lê o bloco inteiro antes de rodar, então uma atualização pode trocar este arquivo sem quebrar nada.
{
cd "$(dirname "$0")" || exit 1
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
echo " [1/3] Instalando as bibliotecas (ffmpeg, Whisper, Playwright)..."
if [ -f package-lock.json ]; then npm ci --no-audit --no-fund --loglevel=error; else npm install --no-audit --no-fund --loglevel=error; fi
if [ $? -ne 0 ]; then
  echo ""
  echo " Não consegui instalar as bibliotecas. Confira a internet e tente de novo."
  erro
fi
# os atalhos .command precisam da permissão de "executável" (o .zip do GitHub não guarda)
chmod +x ./*.command exemplos/*/*.command 2>/dev/null

# ---------------------------------------------------------------- assistente de IA (quem monta a edição)
echo ""
echo " [2/3] Assistente de IA (é ele que monta a edição dos vídeos)"
echo ""
echo "    1 - Claude Code  (Anthropic)  - conta Claude Pro ou Max   [recomendado]"
echo "    2 - Codex        (OpenAI)     - conta ChatGPT"
echo "    3 - Antigravity  (Google)     - conta Google"
echo "    4 - Gemini CLI   (Google)     - conta Google"
echo "    5 - Pular (escolho depois, no programa)"
echo ""
IA=""
while :; do
  read -r -p " Qual IA você quer usar? Digite o número: " r || r=5   # sem terminal = pula
  case "$r" in
    1) IA=claude; IA_CMD=claude; IA_NOME="Claude Code"; IA_ENTRAR="claude auth login" ;;
    2) IA=codex; IA_CMD=codex; IA_NOME="Codex"; IA_ENTRAR="codex login" ;;
    3) IA=antigravity; IA_CMD=agy; IA_NOME="Antigravity"; IA_ENTRAR="agy login" ;;
    4) IA=gemini; IA_CMD=gemini; IA_NOME="Gemini CLI"; IA_ENTRAR="gemini" ;;
    5) ;;
    *) echo " Digite um número de 1 a 5."; continue ;;
  esac
  break
done
if [ -n "$IA" ]; then
  # tudo vai para ~/.local/bin, sem pedir senha (Claude Code e Antigravity: instalador oficial; Codex e Gemini CLI: npm do usuário)
  if command -v "$IA_CMD" >/dev/null 2>&1; then
    echo " $IA_NOME já está instalado."
  elif sim "O $IA_NOME não está instalado. Instalar agora (instalador oficial)?"; then
    case "$IA" in
      claude) curl -fsSL https://claude.ai/install.sh | bash ;;
      antigravity) curl -fsSL https://antigravity.google/cli/install.sh | bash ;;
      codex) npm install -g --prefix "$HOME/.local" @openai/codex --no-audit --no-fund --loglevel=error ;;
      gemini) npm install -g --prefix "$HOME/.local" @google/gemini-cli --no-audit --no-fund --loglevel=error ;;
    esac
    hash -r
  fi
  if command -v "$IA_CMD" >/dev/null 2>&1; then
    # entrar na conta: já conectado = só avisa; senão abre o login da própria IA (navegador) e confere de novo
    node motor/entrar-ia.mjs --ia "$IA"
  else
    echo ""
    echo " [ATENÇÃO] O $IA_NOME NÃO está instalado. Se apareceu um erro acima, confira a internet e se algum antivírus bloqueou."
    echo " Depois, rode este instalador de novo e escolha o $IA_NOME. O resto da instalação continua normalmente."
    echo ""
  fi
fi

# ---------------------------------------------------------------- conferência final + modelos do Whisper
echo ""
echo " [3/3] Conferindo tudo e baixando os modelos de reconhecimento de fala..."
node motor/instalar.mjs ${IA:+--ia "$IA"} || erro

echo ""
echo " Pronto! Para abrir: dois cliques no VolktraEditor da Mesa (ou em \"Abrir VolktraEditor.command\")."
echo " Para trocar de IA depois: no programa, menu lateral, \"Assistente de IA\""
echo " (a IA nova precisa estar instalada: rode este instalador de novo e escolha ela)."
pausar
exit 0
}
