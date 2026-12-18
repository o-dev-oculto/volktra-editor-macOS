---
name: motion-graphics
description: Animações e grafismos do VolktraEditor — textos que pulam (carimbos), zoom de impacto, flash final, legenda animada (temas e destaque) e, nos tutoriais, câmera, setas, cliques, destaques e borrões. Use ao decidir onde, quando e como entram os elementos animados de um vídeo, ou ao ajustar posição/tamanho/cor deles.
---

# Motion graphics

> **Kit Premium:** temas de legenda além do `classico`, os jeitos gigante/emoji/colorida/tremer, os elementos por cima do vídeo (inscreva-se,
> barra de progresso, nome na tela, molduras, setas, figurinhas) e os filtros de cor vêm do Kit Premium — ver `premium\docs\kit.md` quando a pasta existir.

Todos os grafismos são desenhados pelo motor (legenda .ass + ffmpeg no `editar.mjs`; página `motor\tutorial.html`
no Playwright para tutoriais). O trabalho do Claude é **decidir os tempos e o conteúdo** no `edicao.json`.

## Textos que pulam (`carimbos`)
`{ "t": 4.15, "ate": 5.2, "txt": "SACO|ESCONDIDO", "cor": "branco", "som": "whoosh", "zoom": 0.08 }`
- **Cor tem significado** (aprovado): `verde` sucesso · `vermelho` erro/bug/perigo/flagra · `branco` assunto novo ·
  `ouro` final/destaque/chamada. Não use a cor só por enfeite.
- **Quando**: `t` = início da palavra-chave na fala (tempo do `palavras.json` + `narracaoInicio`), ou o instante do
  acontecimento na imagem (confira na folha). Entrar 0,1 s **antes** da palavra fica mais "na batida" que depois.
- **Quanto tempo**: 1,2–2 s (`ate`). Não sobrepor dois carimbos; deixe ≥ 0,2 s entre um e outro.
- **Quantos**: 1 a cada 3–6 s. Vídeo de 30 s → 5 a 8 carimbos. O primeiro até ~1,5 s (gancho).
- **Texto**: MAIÚSCULAS, 1–3 palavras por linha, até 2 linhas (`|` quebra). Use as palavras da fala ou um resumo
  com emoção ("BUGOU?", "PASSOU!"). O motor diminui sozinho texto comprido, mas curto é sempre melhor.
- **Zoom** (punch-in): `0.06` assunto novo · `0.08–0.12` erro/sucesso · `0.15` grande momento · `0.18` final.
- **Final**: último carimbo com `"final": true` (dourado, maior, pulsa, flash branco, zoom lento) + `som: "boom"`,
  sem `ate` (fica até o fim).
- **Posição**: padrão y=720 (vertical) / 330 (horizontal). Se a ação importante da imagem estiver no meio da tela,
  suba com `"carimboY": 440` (ou `"y"` num carimbo só). Nunca acima de y≈300 nem abaixo de ~1150 no vertical
  (colide com a legenda em 1440 e com a safe zone).

## Zoom do começo e flash
- Zoom de entrada automático (`zoomInicio: false` desliga — use se o vídeo já começa com movimento de câmera forte).
- O flash branco e o zoom lento saem sozinhos do carimbo `final`.

## Legenda animada
- Pop do bloco já é automático. O visual vem do tema (`motor\temas.mjs`): `classico` é o aprovado.
- `estilo`: `cor` (palavra falada muda de cor) · `caixa` (caixa colorida atrás — bom para vídeo com fundo claro e
  poluído) · `revelar` (karaokê — bom para frases de impacto/storytelling) · `simples`.
- Texto do vídeo original na altura da legenda → `"legenda": { "desviar": { "y": 1250, "ate": 8.5 } }` só naquele trecho.

## Safe zones (1080×1920)
Nada importante acima de y=250 nem abaixo de y=1570 (interface do app) e evite a faixa da direita x>950 entre
y=900–1600 (botões de curtir/comentar). Horizontal (1920×1080): margem de ~80 px em volta.

## Tutoriais (`motor\tutorial.mjs` — ver skill **video-tutorial**)
- `camera` `{ t, zoom, x, y, dur }`: zoom 1.6–2.2 no campo/botão que vai ser usado, ~0,5 s **antes** do clique;
  volte para `zoom: 1` ao mudar de área. Evite mais de um movimento a cada 2 s (enjoa).
- `setas` `{ t, ate, x, y, de, txt }`: aponte para o alvo 0,5–1 s antes da ação; `txt` curto ("CLIQUE AQUI").
- `cliques` `{ t, x, y }`: no quadro exato do clique (ache na folha com `--t`).
- `destaques` `{ t, ate, x, y, w, h }`: quando a explicação é sobre uma área (menu, painel).
- `borrar` `{ t, ate, x, y, w, h }`: **obrigatório** sobre e-mail, senha, telefone, nome de conta ou qualquer dado pessoal.
- Coordenadas em pixels da gravação de tela (as folhas do `folha.mjs` mostram a grade).

## Conferir sempre
`node motor\folha.mjs --pasta video-<nome> --de final --cada 0.75` e olhe cada carimbo: cabe na tela? cobre o rosto
ou a ação? colide com a legenda? Ajuste e gere de novo.
