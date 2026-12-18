# Editar vídeo — detalhes técnicos (somente vídeo, webcam, vídeo + narração)

> Parte do CLAUDE.md do VolktraEditor (as regras gerais continuam lá). Ler antes de mexer nesta área.

### Formato "somente vídeo"
- Usa o padrão de legenda, textos que pulam, zoom e efeitos descrito acima, com o áudio original do vídeo.
- **Cortar pausas e "éé"** (pessoa falando para a câmera): no formulário "Pausas e éé" → `pedido.json` `"enxugar": nao|sim|zoom`.
  Com sim/zoom: depois das `correcoes`, pôr no edicao.json `"enxugar": { "zoom": false|true }` e rodar
  `node motor\enxugar.mjs --pasta video-X` → `trabalho\enxuto.mp4` + `palavras_enxuto.json` (corta silêncios > 0,3 s, "é/éé/hum/ahn"
  isolados e a 1ª vez de palavra/par repetido; áudio cortado nas amostras com fade de 8 ms; cortes nos quadros exatos;
  `zoom: true` = jump cut com zoom 1,0 ↔ 1,12 a cada corte). O `editar.mjs` usa os dois sozinho; **os tempos dos carimbos
  passam a ser os do vídeo enxuto** (`palavras_enxuto.json`). `"manter": [índices]` impede cortar palavras.
- **Pessoa na câmera: trocar o fundo / esconder o rosto** (Editar novo vídeo → bloco "🎭 Pessoa na câmera" → `pedido.fundoNovo =
  { tipo: volktra|preto|desfocado|false, rosto: mosaico|borrao|false }`). **O app roda `motor\fundo.mjs` ANTES do Claude** (`prepararFundo`
  no `edicao-claude.mjs`, com andamento) → `trabalho\fundo.mp4` (já com o `recorte` do pedido, no tamanho da saída, com o som). No edicao.json:
  `"video": "trabalho/fundo.mp4"` e `"recorte": false` (o editar.mjs não recorta vídeo de `trabalho\`). Se o pedido não marcou mas o roteiro
  pedir ("troca o fundo", "borra meu rosto"), rode `node motor\fundo.mjs --pasta video-X [--fundo volktra|preto|desfocado|nenhum]
  [--rosto mosaico|borrao|nenhum] [--previa T]` (ou `"fundoNovo"` no edicao.json) — **não escreva outro script para isso**.
  Como funciona (rápido: vídeo de 36 s ≈ 50 s): 1ª passada numa cópia pequena — máscara da pessoa com o MODNet (`Xenova/modnet`, baixado 1x
  para `modelos-voz\`, chamado direto no onnxruntime-node em 384x224, a cada 2 quadros) → `trabalho\fundo\mascara.mkv`, e rosto com o
  UltraFace (`rosto.mjs`) 5x/s, interpolado e suavizado; 2ª passada só no ffmpeg: `maskedmerge` (pessoa por cima do fundo) + mosaico/borrão
  numa caixa que segue o rosto (`sendcmd` com `crop@r`/`overlay@r`, rodando com cwd em `trabalho\fundo`). Não refaz se nada mudou
  (`trabalho\fundo\chave.json`; `--forcar` refaz). Fundo `volktra` = preto + verde, grade, HUD, logo e uma faixa de luz descendo.
  Nunca processar quadro inteiro em JavaScript puro (o 1º jeito levou ~1,2 s por quadro).
  `"marca": false` no `fundoNovo` = fundo volktra sem logo e sem o nome VOLKTRA. **Pedaço do fundo real aparecendo ao lado da pessoa**
  (mesa, fio, cadeira): `"limpeza": 0.45` no `fundoNovo` (corta o meio transparente da máscara, apaga pedaços soltos longe do corpo e,
  com câmera parada, o que for igual à "foto do fundo real").
- `"focoX"` (0–1) no edicao.json = onde fica o centro quando o vídeo é cortado para caber (`encaixe: "cortar"`); `"focoY"` idem.
- **Recortar uma área** (Editar novo vídeo → "✂ Recortar uma área do vídeo", vale para os dois formatos): o usuário marca um retângulo
  no quadro (proporção do vídeo final, 1:1, 4:5, 16:9 ou livre) e escolhe "Preencher a tela" ou "Inteira, com fundo borrado" →
  `pedido.recorte = { x, y, w, h (0–1 do quadro), encaixe }`. **Ao montar o edicao.json, copiar `"recorte": { x, y, w, h }` e
  `"encaixe"`**; os tempos, a legenda e os textos não mudam. O `editar.mjs` corta essa área antes de tudo (o encaixe vale para a área)
  e, se o edicao.json não tiver `recorte`, usa o do pedido. O 🎬 Editor da tela mostra só a área na prévia.

### Webcam por cima (picture-in-picture) — vale para Editar novo vídeo, Tutorial e Vídeo animado
- Bloco **"🎥 Webcam por cima"** nos formulários: o usuário anexa um vídeo da webcam e escolhe **modo** `acompanhar` (a gravação inteira,
  no mesmo tempo do vídeo) ou `loop` (clipe curto, ex. 30 s, repetindo do começo ao fim para simular uma webcam ao vivo), canto
  (`sup-dir`|`sup-esq`|`inf-dir`|`inf-esq`), formato (`retangulo` 4:3 / 3:4 | `quadrado` | `circulo`), tamanho (% da largura), borda
  (cor ou `false`), `som` (mistura o som da webcam) e `ajuste` (s: a webcam começou a gravar depois do vídeo; negativo = antes).
  → `pedido.webcam`; o arquivo vai pela rota própria `PUT /api/projetos/<id>/webcam` e fica na pasta como `webcam-<nome>` (`pedido.webcam.arquivo`).
- **O `editar.mjs` põe sozinho** (campo `"webcam"` no edicao.json; sem ele, usa o do pedido): depois do zoom (não treme no punch-in) e por
  baixo da legenda e dos textos que pulam; cantos dentro das safe zones (vertical: em cima y=250; embaixo termina acima da legenda).
  Máscara e borda são desenhadas 1 vez e repetidas (nada de geq por quadro: deixa a gravação lenta).
- No modo `acompanhar` a webcam é cortada igual ao vídeo: com pausas cortadas usa os trechos do `trabalho\enxugar.json`; no tutorial o
  `tutorial.mjs` passa `webcam.trechos` (corte + aceleração de cada trecho, gravações na ordem). Acabou a webcam = ela some.
- Campos extras só pelo edicao.json: `"formato": "original"` (mantém a proporção da gravação, ex.: webcam 16:9 inteira, sem cortar as bordas), `x`/`y` (centro em px), `recorte` {x,y,w,h} (só uma área da webcam), `volume`, `trechos` [{de, ate, vel}].
- Webcam com a fala e vídeo sem fala: usar a webcam como `"narracao"` (formato vídeo + narração) para a legenda sair dela.

### Formato "vídeo + narração"
Vídeo só com som de fundo + narração gravada pelo usuário (ex.: `narracao.mp3`):
- A legenda sai da NARRAÇÃO (`"narracao"` no `edicao.json`; o `transcrever.mjs` já usa ela).
- A narração entra em `narracaoInicio` (0,25 s). O som original abaixa durante a fala (de 1,0 para 0,18)
  e volta ao normal depois.
- Música de fundo gerada por código (`"musica": "tensao"` ou `"alegre"`), que também abaixa durante a fala
  (0,32 → 0,11).
- Mesmo padrão de legenda, textos que pulam, zoom e efeitos. Se a ação do vídeo ficar no meio
  da tela, subir os textos que pulam (`"carimboY": 440`).
- Terminar com uma chamada para comentar (ex.: "E VOCÊ?" → "COMENTA AÍ!").
- Os textos que pulam diminuem sozinhos se a frase for comprida (não saem da tela).
