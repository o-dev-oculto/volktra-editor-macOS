# Carrossel / post — detalhes técnicos

> Parte do CLAUDE.md do VolktraEditor (as regras gerais continuam lá). Ler antes de mexer nesta área.

## CARROSSEL / POST
Menu **Carrossel / post**: slides em imagem feitos por código (HTML desenhado no Playwright). Pedido: `tipo: "carrossel"` +
`formatoPost` (feed = 1080×1350 | stories = 1080×1920), `visual` (paleta do `motor\visuais.mjs`), `slides` (auto|5|7|10),
`fonteTitulo`, `perfil` (@), `chamadaFinal`, `materiais`; o `roteiro.txt` = assunto ou texto dos slides.
- Código: **`motor\carrossel.mjs`** (campos e tipos de slide no topo: capa, texto, lista, passos, numero, citacao, comparacao,
  imagem, final; marcações `*destaque*`, `{marca-texto}`, `~itálico~`, `|`). O texto de cada slide cresce/diminui sozinho para
  caber; abaixo de 70% o script avisa (dividir o slide). Stories respeita as safe zones (250 px em cima, 350 px embaixo).
- Saída: `carrossel\01.png…`, `carrossel\legenda-post.txt`, `carrossel\carrossel.json` ("pronto") e a folha
  `trabalho\carrossel-folha.jpg` (conferir com Read). `--so N` refaz um slide.
- Modelo: `exemplos\carrossel\edicao.json`. Critério editorial: skill **carrossel**.
- Em Meus vídeos: "Ver slides" (baixar um a um ou todos, copiar a legenda do post).
