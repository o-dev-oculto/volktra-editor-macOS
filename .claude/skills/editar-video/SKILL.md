---
name: editar-video
description: Edita um vídeo do VolktraEditor de ponta a ponta (formatos "somente vídeo" e "vídeo + narração") — monta o edicao.json, transcreve, corrige a legenda, escolhe os textos que pulam, gera o video_editado.mp4, confere e cria o atalho .command. Use sempre que pedirem para editar, refazer ou ajustar um vídeo de uma pasta video-*, inclusive pelo botão "Editar agora".
---

# Editar vídeo (VolktraEditor)

O CLAUDE.md tem as regras (padrão aprovado, formatos, pastas); `referencia.md` (nesta pasta) tem os detalhes de pausas, fundo/rosto, recorte, webcam e vídeo + narração — ler antes. Esta skill é o **roteiro de trabalho** e o
**critério editorial** — o que faz um vídeo curto prender a atenção.

## 0. Antes de começar
- Pedido com `tipo`/`formato` **"animado"** (vídeo feito do zero, sem vídeo gravado) → siga a skill **video-animado**.
  Pedido `tutorial` → skill **video-tutorial**. Pedido `cortes` (vídeo longo → vários curtos) → skill **cortes**.
  Pedido `carrossel` (post em imagens) → skill **carrossel**.
- Leia `projetos\video-<nome>\pedido.json` (formato, roteiro, música, plataformas, `orientacao`, `legenda`) e o `roteiro.txt`.
- Sem `pedido.json` e sem formato dito pelo usuário → **perguntar** o formato (exceto no modo "Editar agora":
  aí decidir pelo que tem na pasta — tem narração = "vídeo + narração" — e anotar a dúvida no resumo).
- `node motor\conferir.mjs --pasta video-<nome> --de <original>` → resolução, som, volume, silêncios.
  Original < 720 px no lado menor = avisar que vai ficar borrado. Conteúdo de terceiros = avisar sobre direitos.

## 1. Vários vídeos?
`node motor\juntar.mjs --pasta video-<nome>` (ordem da lista `videos` do pedido) → `juntado.mp4`; use
`"video": "juntado.mp4"`.

## 2. edicao.json
Copie o modelo do formato (`exemplos\somente-video\edicao.json` = somente vídeo; `exemplos\video-narracao\edicao.json` = vídeo + narração)
e ajuste. Copie do pedido: `orientacao` (se horizontal), `musica`, e o bloco `legenda` (fonte, tamanho, y se não for
null, tema, estilo, cores, `ativa: false`, `maiusculas: false`). Campos completos: topo do `motor\editar.mjs`.
Comece com `carimbos: []` e `correcoes: {}` — eles vêm depois da transcrição.

> **Recorte** (`pedido.recorte`): o usuário marcou só uma área do vídeo (webcam, pedaço do jogo, uma pessoa). Copie `"recorte": { x, y, w, h }`
> e `"encaixe": pedido.recorte.encaixe`. Ao olhar as folhas (`folha.mjs`), lembre que só essa área aparece no vídeo final: textos que pulam e
> zoom têm que fazer sentido para ela.

> **Marca** (`pedido.marca`): copie `"marca": "<id>"` para o edicao.json. Logo, vinhetas e (animado/carrossel) cores, fontes e @ saem sozinhos
> (motormarca.mjs). Use as `hashtags` do pedido na legenda do post. O que o pedido trouxer explícito (cores, fonte, chamada) vence a marca.

## 3. Ouvir a fala
Siga a skill **escutar-fala** (transcrever → listar palavras → corrigir → anotar dúvidas).

## 3b. Cortar pausas e "éé" (pedido com `enxugar`: sim | zoom)
Só no "somente vídeo" (alguém falando para a câmera). Depois das `correcoes`, ponha no edicao.json
`"enxugar": { "zoom": false }` (sim) ou `{ "zoom": true }` (zoom = jump cut com zoom alternado) e rode
`node motor\enxugar.mjs --pasta video-<nome>`. Ele mostra quanto encurtou e as palavras cortadas (vício/repetida).
Se cortou algo que fazia parte da fala (ex.: "muito muito" de ênfase), ponha o índice em `"manter": [..]` e rode de novo.
**A partir daqui os tempos são os do vídeo enxuto**: carimbos e sons pelos tempos do `palavras_enxuto.json`.
O `editar.mjs` já usa o vídeo enxuto sozinho.

## 4. Textos que pulam, zoom e sons
Siga a skill **motion-graphics** (onde pôr, quantos, cor, som, zoom).

## 5. Gerar
`node motor\editar.mjs --pasta video-<nome>` → `video_editado.mp4` + `legenda.srt`.

## 6. Conferir (obrigatório)
Siga a skill **conferir-video**. Só diga que está pronto depois de olhar as folhas e o relatório do `conferir.mjs`.

## 7. Atalho
`projetos/video-<nome>/Editar video do <nome>.command` (bash, LF; ver "Atalho de um vídeo" no CLAUDE.md).
Depois de escrever, dar a permissão de executável:
`node -e "require('fs').chmodSync(process.argv[1], 0o755)" "projetos/video-<nome>/Editar video do <nome>.command"`

## Critério editorial (vídeo curto)
- **Gancho nos 2 primeiros segundos**: o primeiro texto que pula deve entrar até ~1,5 s e resumir a promessa
  ou o conflito do vídeo ("PEGO NO|FLAGRA!", "NINGUÉM SABE|DISSO"). Sem gancho, a pessoa passa o vídeo.
- **Ritmo**: um acontecimento visual (texto que pula, zoom ou som) a cada 3–6 s. Mais que isso cansa;
  menos deixa o vídeo parado. Silêncio > 2 s no meio de um Short é candidato a corte (avise o usuário).
- **Final**: sempre um carimbo `final: true` dourado com `boom`, de preferência uma chamada
  (formato narração: "E VOCÊ?" → "COMENTA AÍ!").
- Textos curtos: 1–3 palavras por linha, no máximo 2 linhas (`"LINHA 1|LINHA 2"`). Palavras do próprio vídeo
  funcionam melhor que frases inventadas.
- Ajuste pedido pelo usuário vale **só para aquele vídeo** (`edicao.json`); só mexa no topo do `motor\editar.mjs`
  se ele pedir mudança para todos os vídeos.

## Última mensagem (sempre)
Curta, em português: o que foi feito, trechos da legenda com dúvida (com o tempo), avisos (baixa resolução,
terceiros, dados pessoais na tela, silêncios longos) e o que o `conferir.mjs` acusou.
