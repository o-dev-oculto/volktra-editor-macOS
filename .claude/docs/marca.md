# Minha marca (Brand Kit)

> Parte do CLAUDE.md do VolktraEditor (as regras gerais continuam lá). Ler antes de mexer nesta área.

## MINHA MARCA (Brand Kit)
Menu **Minha marca** (Biblioteca). Código: `motor\marca.mjs` (ler/salvar/aplicar) + `interface\marcas.mjs` (rotas `/api/marcas`). Cada marca em
`projetos\marcas\<id>\` (`marca.json` + `logo.png` + `intro.mp4`/`outro.mp4`); várias marcas (agência), uma é a **padrão**.
- Campos: cores (principal, destaque, texto, fundo), fontes (títulos, textos), legenda (fonte, tema), logo (posição, tamanho, transparência,
  "mostrar nos vídeos"), vinhetas de abertura/encerramento (+ "usar também nos cortes curtos", padrão NÃO: vinheta no começo de Short
  derruba a retenção), chamada final, @ e hashtags. A tela tem prévia 9:16.
- Todo formulário com "Enviar" ganha o seletor **Marca** (a padrão vem marcada; "Nenhuma" desliga) → `pedido.marca`. O servidor
  (`noPedido`) usa a marca como padrão do que ficou vazio: chamada final, @ (`perfil`), `hashtags`, e a legenda quando o formulário
  ficou com a padrão (Arial Black + clássico, sem cores mudadas).
- **Ao montar o edicao.json, copiar `"marca": "<id>"` do pedido** (e usar as `hashtags` do pedido nas legendas de post). Os motores fazem o resto:
  `editar.mjs` põe a logo (marca d'água, longe das áreas que o app cobre) e as vinhetas (o .srt atrasa junto); `animado.mjs` e
  `carrossel.mjs` chamam `aplicarMarca(CFG)` (cores viram a paleta, fontes, @); o tutorial e o animado passam a marca para o acabamento;
  nos cortes o `cortes.mjs` marca `corte: true` (vinheta só com "vinhetasNosCortes").
- Thumbnail: "Aplicar a marca" (fonte dos títulos, cores e a logo como imagem por cima).
