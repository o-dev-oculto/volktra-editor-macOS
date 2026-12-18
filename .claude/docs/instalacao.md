# Instalação (macOS)

> Parte do CLAUDE.md do VolktraEditor (as regras gerais continuam lá). Ler antes de mexer nesta área.

## INSTALAÇÃO
- **`Instalar VolktraEditor.command`** (bash): confere o Node (oferece instalar pelo Homebrew ou baixar o .pkg LTS oficial de
  nodejs.org e instalar com `sudo installer`), roda `npm ci`, dá permissão de executável aos `.command`, oferece instalar o
  Claude Code (instalador oficial: `curl -fsSL https://claude.ai/install.sh | bash`) e roda **`node motor/instalar.mjs`**, que confere
  Node, macOS (11 ou mais novo), ffmpeg, codificador da placa (VideoToolbox → x264), navegador (Chrome/Edge; sem eles, baixa o
  Chromium do Playwright), three.js, copia Arial Black e Impact de `/System/Library/Fonts/Supplemental` (são da Microsoft: não
  distribuir os arquivos; na biblioteca ficam como `ariblk.ttf`/`impact.ttf`), baixa os modelos do Whisper em `modelos-voz/`, põe
  `~/.local/bin` no `~/.zshrc` (Claude Code) e cria o **VolktraEditor.app**. Grava `motor/instalacao.json`. `--sem-modelos` = só confere.
- **Primeira vez que abre um `.command` baixado da internet:** o macOS bloqueia ("não pode ser aberto porque é de um desenvolvedor
  não identificado"). Solução: **botão direito > Abrir > Abrir** (só na 1ª vez). Pasta clonada com `git clone` não tem esse bloqueio.
  Se o .zip foi extraído e os `.command` perderam a permissão: `chmod +x *.command` no Terminal, dentro da pasta.
- **VolktraEditor.app** (`criarAppMac` em `interface/janela.mjs`): app mínimo criado na Mesa e em `~/Applications`, com o ícone
  (sips + iconutil) e um script que entra na pasta do VolktraEditor e roda o `Abrir VolktraEditor.command --sem-terminal` (sem janela do
  Terminal; avisos em caixa de diálogo). Como é criado no próprio Mac, não tem "quarentena". Mudou a pasta de lugar → rodar o instalador de novo.
- **Programa aberto pelo Finder não herda o PATH do Terminal**: os `.command`, o app e o `motor/plataforma.mjs` somam
  `/opt/homebrew/bin`, `/usr/local/bin` e `~/.local/bin` ao PATH (Node do Homebrew/.pkg e o `claude`).
- `package.json` tem `allowScripts` (npm 11+ bloqueia scripts de instalação): ffmpeg-static, onnxruntime-node, sharp,
  protobufjs precisam rodar. Se atualizar uma versão, atualizar ali também.
- `Abrir VolktraEditor.command` avisa para rodar o instalador se faltar `node_modules`.
- Os `.command` rodam tudo dentro de `{ … }` (o bash lê o bloco inteiro antes: a atualização pode trocar o próprio arquivo)
  e nenhum caminho de saída fecha sem mostrar a mensagem (`read -n 1` = "aperte qualquer tecla").
- **Todo `.command` precisa de quebra de linha LF e permissão de executável** (`.gitattributes` força LF; no git, gravar com
  `git update-index --chmod=+x`). O atualizador devolve a permissão depois de aplicar um .zip (`corrigirPermissoes`).
- Textos da interface não falam em "navegador"/"aba"/"janela do servidor": o usuário vê uma janela de programa. Para "reiniciar",
  orientar: fechar a janela, esperar ~30 s (o servidor fecha uns 20 s depois) e abrir pelo VolktraEditor da Mesa.
- `licencas/` tem as licenças de terceiros (`TERCEIROS.txt` = bibliotecas; `fontes/` = licença de cada fonte).
- Conhecido: `transcrever.mjs --modelo Xenova/whisper-base` devolve 0 palavras (o `whisper-small`, padrão, funciona).
