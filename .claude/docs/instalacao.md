# Instalação (macOS)

> Parte do CLAUDE.md do VolktraEditor (as regras gerais continuam lá). Ler antes de mexer nesta área.

## INSTALAÇÃO
- **`Instalar VolktraEditor.command`** (bash): confere o Node (oferece instalar pelo Homebrew ou baixar o .pkg LTS oficial de
  nodejs.org e instalar com `sudo installer`), instala as bibliotecas (`motor/bibliotecas.mjs --instalar`), dá permissão
  de executável aos `.command` e abre o programa. IA, conta e modelos de fala ficam para as boas-vindas. `--sem-abrir` = não abre no fim
  (o instalador do Kit Premium usa). Roda **`node motor/instalar.mjs --sem-modelos`**, que confere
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
- `Abrir VolktraEditor.command` roda antes `motor/oficina.mjs --se-precisar --janela`: biblioteca faltando ou atualização pela metade =
  conserta sozinho mostrando as etapas e já abre o programa (sai com 10). Sem o Node, oferece rodar o instalador.
- Os `.command` rodam tudo dentro de `{ … }` (o bash lê o bloco inteiro antes: a atualização pode trocar o próprio arquivo)
  e nenhum caminho de saída fecha sem mostrar a mensagem (`read -n 1` = "aperte qualquer tecla").
- **Todo `.command` precisa de quebra de linha LF e permissão de executável** (`.gitattributes` força LF; no git, gravar com
  `git update-index --chmod=+x`). O atualizador devolve a permissão depois de aplicar um .zip (`corrigirPermissoes`).
- Textos da interface não falam em "navegador"/"aba"/"janela do servidor": o usuário vê uma janela de programa. Para "reiniciar",
  orientar: fechar a janela, esperar ~30 s (o servidor fecha uns 20 s depois) e abrir pelo VolktraEditor da Mesa.
- `licencas/` tem as licenças de terceiros (`TERCEIROS.txt` = bibliotecas; `fontes/` = licença de cada fonte).
- Conhecido: `transcrever.mjs --modelo Xenova/whisper-base` devolve 0 palavras (o `whisper-small`, padrão, funciona).

## Oficina: o que só dá para fazer com o programa fechado
- **`motor\oficina.mjs --fazer atualizar|voltar|consertar`**: o servidor chama (`chamarOficina`, `interface\saude.mjs`) e fecha. Ela espera,
  assume o **mesmo endereço** (127.0.0.1:4600) e responde só `GET /api/oficina` (etapas), roda o trabalho em outro processo e abre o programa
  de novo. A janela que já estava aberta mostra as etapas (`oficina.js`) e recarrega; sem janela olhando, abre uma. Nada de console preto.
- O trabalho avisa com `@@ETAPA id` e `@@FALHA texto` (`etapa()`/`falha()` do `bibliotecas.mjs`). Registro em
  `~/Library/Application Support/VolktraEditor/oficina.log`; resultado em `oficina.json` (falhou → faixa no alto do programa).
- Endereço ainda ocupado depois de 20 s = outro VolktraEditor aberto: não mexe em nada.
- **Bibliotecas** (`reinstalarBibliotecas`): `node_modules` vira `node_modules-antigo`, roda `npm ci` e só então a antiga é apagada. Sem internet,
  npm com erro ou arquivo preso = a antiga volta. Nunca rodar `npm ci` direto por cima.
- **`motor\consertar.mjs`**: desfaz atualização pela metade → bibliotecas → `instalar.mjs`.

## Tela "Saúde do programa" (`interface\saude.mjs`, módulo SD do `programa.js`)
- `GET /api/saude[?conferir]`, `POST /api/saude/corrigir {id}` (fontes, modelos, atalho: com o programa aberto), `POST /api/saude/consertar`,
  `GET /api/saude/relatorio` (passa pelo `limparRelatorio`: sem usuário, e-mail, chave, token nem nome de projeto; o usuário vê antes de colar).
- **Boas-vindas** (módulo BV): só na primeira abertura de quem nunca usou (`projetos\boas-vindas.json` marca que já passou): IA → modelos de fala → pronto.
- Testes numa cópia: `PORTA`, `APPDATA`, `VOLKTRA_SEM_NAVEGADOR=1` e `VOLKTRA_SEM_ATALHO=1` (não mexe no atalho da Área de Trabalho).
