# Banco de mídia livre (fotos e vídeos sem direitos autorais)

> Parte do CLAUDE.md do VolktraEditor (as regras gerais continuam lá). Ler antes de mexer nesta área.

- Menu **Banco de mídia** (seção Áudio) e janela `#m-midia` (Editor de cenas → 🔎 Buscar no banco de mídia). Código: `motor\midia.mjs`
  (busca + download + chaves; também linha de comando), `interface\midia.mjs` (rotas `/api/midia/*`), `interface\publico\midia.js`/`midia.css`.
- Bancos, só por API oficial: **Pexels** e **Pixabay** (fotos e vídeos; chave GRÁTIS da conta do próprio usuário, testada e guardada no
  Chaveiro do macOS em `~/Library/Application Support/VolktraEditor/midia/cofre.dat`, o mesmo cofre da área YouTube (Chaveiro do macOS)), **Openverse** e **Wikimedia Commons**
  (só fotos, sem chave; só licenças que deixam usar em vídeo monetizado e recortar). Nada de IA: são fotos e vídeos reais.
- Só o texto buscado vai para o banco. Cache de 24 h por busca em `~/Library/Application Support/VolktraEditor/midia/cache` (o Pixabay pede).
- O arquivo vai para `projetos\video-X\materiais\<banco>-<id>.<ext>` e o crédito (autor, licença, página) para `materiais\creditos.txt`.
  Licença CC BY/BY-SA pede crédito: **avisar o usuário para pôr o creditos.txt na descrição do vídeo**.
- O servidor só baixa o que ele mesmo achou numa busca (a tela manda banco + id, nunca um endereço).
- **Claude** (vídeo animado, b-roll): `node motor\midia.mjs --buscar "termo em inglês" [--tipo video] [--orientacao vertical]` lista;
  `--pasta video-X --buscar "..." --baixar 1,3` (ou `--baixar auto --qtd 2`) baixa → usar em cenas `imagem`/`video`. Buscar em inglês acha
  mais; escolher o que combina com a fala, nunca pessoas reconhecíveis em contexto que as constranja, nem marcas/logos em destaque.
  Sem chave do Pexels/Pixabay não há vídeos: avisar o usuário que ele pode cadastrar a chave grátis na tela Banco de mídia.
