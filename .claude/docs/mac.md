# Versão macOS — o que muda e como testar

> Parte do CLAUDE.md do VolktraEditor (versão Mac). Ler antes de mexer em qualquer coisa que fale com o sistema
> (Finder, Lixeira, Chaveiro, janelas de escolher arquivo, placa de vídeo, navegador, fontes, atalhos).

## Onde fica o que muda de um sistema para outro
Tudo em **`motor/plataforma.mjs`**. O resto do programa só chama as funções de lá:

| Coisa | Mac | Função |
|---|---|---|
| Atalhos de dois cliques | `.command` (bash, LF, executável) | `atalho('Abrir')`, `EXT_ATALHO` |
| Dados fora da pasta do programa | `~/Library/Application Support/VolktraEditor` | `PASTA_APP` |
| npm / npx | `npm` / `npx` | `NPM`, `NPX` |
| Notificação "vídeo pronto" | `osascript` (display notification) | `notificar()` |
| Placa de vídeo | VideoToolbox (16 Mb/s) → x264 | `codecsVideo(listaDoWindows)` |
| Navegador que desenha os quadros | Chrome → Edge → Chromium do Playwright; ANGLE em Metal | `CANAIS_NAVEGADOR`, `ARGS_GPU_NAVEGADOR` |
| Janela do programa (modo --app) | Chrome/Edge/Chromium/Brave em /Applications | `acharNavegador()` |
| Abrir pasta / mostrar arquivo | `open` / `open -R` | `abrirPasta`, `mostrarArquivo` |
| Lixeira | Finder (osascript JavaScript) | `paraLixeira` |
| Escolher arquivo / pasta | `choose file` / `choose folder` (AppleScript) | `janelaArquivos`, `janelaPasta` (+ versões Sync) |
| Cofre (tokens YouTube, chaves do banco de mídia) | chave aleatória no Chaveiro (`security -i`, pela entrada padrão) + AES-256-GCM | `cofreCifrar`, `cofreDecifrar` |
| Fontes da Microsoft | `/System/Library/Fonts/Supplemental` ("Arial Black.ttf", "Impact.ttf") | `acharFonteSistema` |
| Encerrar processo e filhos | `process.kill(-pid)` (processos abertos com `detached`) | `matarArvore` |
| Claude Code | `~/.local/bin/claude` (somado ao PATH; o instalador põe no `~/.zshrc`) | `PASTA_CLAUDE` |
| yt-dlp | `yt-dlp_macos` (não precisa de Python) | `motor/ytdlp.mjs` |
| Atalho na Mesa | `VolktraEditor.app` (Info.plist + script + ícone .icns via sips/iconutil) | `criarAtalho` (`interface/janela.mjs`) |

O mesmo `plataforma.mjs` já tem o caminho do **Linux** (xdg-open, gio trash, zenity, secret-tool, .desktop) e mantém o do
**Windows** igual ao original: dá para juntar as três versões num código só no futuro.

## Ainda não testado num Mac de verdade (escrito no Windows)
Rodar este roteiro num Mac (de preferência um com chip Apple e outro Intel) e anotar o que falhar:
1. Baixar o .zip do GitHub, extrair, **botão direito → Abrir** no `Instalar VolktraEditor.command`.
   - sem Node: as duas opções (Homebrew e .pkg oficial com senha); com Node antigo (< 20): mensagem.
   - `npm ci` termina (sharp, onnxruntime-node e ffmpeg-static baixam a versão do Mac).
   - `node motor/instalar.mjs`: placa = "Apple (VideoToolbox)"; navegador; Arial Black/Impact copiadas; Whisper baixado;
     `~/.zshrc` com o `~/.local/bin`; **VolktraEditor.app** na Mesa com o ícone verde.
2. Dois cliques no **VolktraEditor.app**: abre a janela de programa (Chrome --app), sem Terminal. Fechar a janela fecha o servidor (~90 s).
3. Gerar o exemplo: `exemplos/animado/Gerar exemplo animado.command` → vídeo sai e abre no QuickTime. Conferir com
   `node motor/conferir.mjs --de exemplos/animado/video_editado.mp4` (H.264 1080×1920 30 fps, -14 LUFS).
4. Editar um vídeo com narração (Whisper + editar.mjs) e um vídeo tutorial (tutorial.mjs) pela tela, com o "Editar agora".
5. Meus vídeos: 📁 abre no Finder; excluir vai para a Lixeira; "Limpar arquivos temporários".
6. Área YouTube: cadastrar credenciais (o macOS pede para liberar o acesso ao Chaveiro na 1ª vez), escolher vídeos pela janela
   do Finder, "mostrar no Finder".
7. Banco de mídia (chave Pexels no Chaveiro), Cortes de live (yt-dlp_macos baixa sozinho), Gravar narração (permissão de microfone).
8. Atualizações: "Atualizar agora" (as etapas aparecem na mesma janela), "Voltar para a versão anterior", o botão "Consertar" e o `Atualizar VolktraEditor.command`.
9. Assistentes de IA: instalar (vai para `~/.local/bin`), entrar na conta de cada uma (a página abre sozinha), Testar, Cancelar no meio (não pode
   sobrar processo) e a chave do Gemini (Chaveiro). Boas-vindas numa pasta nova, com o download dos modelos de fala.

## Conhecido / a fazer
- **Repositório de atualização**: `REPO` no `motor/atualizar.mjs` = `o-dev-oculto/volktra-editor-macOS` (o repositório desta versão; o README,
  o LEIA-ME e o instalador do Kit Premium citam o mesmo endereço). Mudou o repositório → trocar nos quatro.
- **Instalador do Kit Premium para Mac** (`Instalar Kit Premium.command`, na raiz do `VolktraEditor-Kit-Premium-<versão>-Mac.zip`):
  mesmo papel do `.bat` + `instalar-kit.ps1` do Windows (acha o VolktraEditor, baixa do GitHub `o-dev-oculto/volktra-editor-macOS` se faltar,
  roda o `Instalar VolktraEditor.command` se ele não terminou, depois `node premium/instalar-kit.mjs --pasta X`). Escrito e testado no
  Git Bash do Windows; **ainda não rodou num Mac de verdade** — testar: kit extraído dentro e fora da pasta do programa, sem o
  programa (baixa e instala), a janela de escolher pasta (osascript), o aviso de "não pode ser aberto" do Gatekeeper.
- Textos que o programa manda para o Claude (prompts em `interface/*.mjs`) ainda escrevem caminhos com `\`: o CLAUDE.md avisa o Claude
  para trocar por `/`. Limpar aos poucos.
- VideoToolbox usa taxa fixa (16 Mb/s), não "qualidade constante" (nem todo Mac tem). Se a qualidade/tamanho não ficar bom, ajustar o
  `bitrate` em `codecsVideo`.
- App sem assinatura da Apple: criado no próprio Mac pelo instalador, por isso não tem quarentena. Se um dia o .app for distribuído
  pronto (num .dmg), vai precisar de assinatura e notarização da Apple (conta de desenvolvedor).
