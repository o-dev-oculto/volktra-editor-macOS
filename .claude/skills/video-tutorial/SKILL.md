---
name: video-tutorial
description: Transforma gravações de tela em vídeo tutorial do VolktraEditor (tipo "tutorial": janela verde, PASSO N DE X, câmera com zoom, setas, cliques, destaques, borrão de dados pessoais). Use quando o pedido.json tiver tipo "tutorial" ou pedirem para editar uma gravação de tela / passo a passo.
---

# Vídeo tutorial

> Detalhes técnicos completos (campos, cenas, estilos, sons automáticos): **`referencia.md`** nesta pasta — ler antes de começar.

Modelo de `edicao.json`: `exemplos\tutorial\edicao.json`. Todos os campos: topo do `motor\tutorial.mjs`.
Os grafismos (câmera, setas, cliques, destaques, borrar, carimbos) seguem a skill **motion-graphics**.

## Passo a passo
1. Leia o `pedido.json` (`passos`, `fala`: narracao | gravacao | nenhuma, `efeitos`, `chamadaFinal`, `orientacao`).
2. Monte o `edicao.json`: `tipo: "tutorial"`, `titulo` ("COMO FAZER|TAL COISA" — a última linha fica verde),
   `trechos` `[ { video, de, ate, vel } ]`. Corte o começo/fim parados e use `vel` 2–4 em carregamentos,
   esperas e digitação longa. Narração → `narracao` (de preferência o `voz_aprimorada.wav`).
3. `node motor\tutorial.mjs --pasta video-X --ate tela` → `trabalho\tela.mp4`.
4. Ache onde e quando as coisas acontecem:
   - `node motor\folha.mjs --pasta video-X` (grade a cada 2 s; `--cada 1` para mais detalhe)
   - `node motor\folha.mjs --pasta video-X --t 12.5` (um quadro grande com grade fina) para o clique exato.
   - Fala: `node motor\transcrever.mjs --pasta video-X` + `node motor\conferir.mjs --pasta video-X --palavras`
     (skill **escutar-fala**). Os passos devem entrar quando a fala começa a explicar aquele passo.
5. Preencha `passos`, `camera`, `setas`, `cliques`, `destaques`, `borrar`, `carimbos` (tempos do vídeo final,
   x/y em px da tela).
6. `node motor\tutorial.mjs --pasta video-X` → `video_editado.mp4` (refaz só o que mudou; retoma se parar).
7. Conferir (skill **conferir-video**): `folha.mjs --de final --cada 0.75` + `conferir.mjs`.
8. Atalho `projetos/video-X/Editar video do X.command` (bash, LF e executável: ver "Atalho de um vídeo" no CLAUDE.md).

## Regras
- **Dados pessoais**: procure nas folhas e-mail, senha, telefone, CPF, nome de usuário, notificações, abas do
  navegador. Cubra com `borrar` e avise o usuário (no modo "Editar agora", cubra e liste no resumo).
- Gravação de baixa resolução (< 1280 px de largura) → zoom acima de 1,6 borra; avise e use zoom menor.
- Cada passo do `pedido.json` vira um item de `passos` (com whoosh automático). Texto do passo curto (até ~25 letras).
- Termine com a `chamadaFinal` do pedido como carimbo `final: true` dourado.
- `trabalho\quadros` e `trabalho\render` ocupam ~200 MB por minuto; podem ser apagados depois de pronto.
