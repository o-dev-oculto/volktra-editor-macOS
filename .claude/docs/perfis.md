# Perfis de canal

> Parte do CLAUDE.md do VolktraEditor (as regras gerais continuam lá). Ler antes de mexer nesta área, ao criar um perfil
> e ao editar um vídeo cujo `pedido.json` tem `"perfilCanal"`.

## O que é
Um **perfil de canal** é o PADRÃO de um canal, para o roteiro e para o vídeo: o usuário escolhe o perfil no topo do formulário
(barra "⭐ Perfil do canal") e o vídeo sai no padrão do canal. O menu **Roteiro** usa os mesmos perfis (sobre o canal, regras de fala,
textos-modelo). É dado do usuário: fica em `projetos\perfis\<id>\` (a atualização nunca mexe) e **nunca** muda `motor\visuais.mjs`,
as skills nem o CLAUDE.md.

```
projetos\perfis\<id>\
  perfil.json          nome, canal, regras (de roteiro), modelos, padroes, video { ... }
  arquivos\            arquivos fixos (webcam em loop, mascote, logo, vinheta, música)
  referencias\         vídeos de referência (só para estudar o jeito de editar)
  modelo-edicao.json   MODELO APROVADO: o edicao.json de um vídeo do canal que ficou certo
  proposta.json        proposta da IA esperando o usuário conferir (vira proposta-aplicada.json ao salvar)
  piloto.mp4           vídeo piloto (vídeo animado) · pedido.json + trabalho\ = tarefa da IA que criou o perfil
```
Código: `interface\perfis.mjs` (dados, rotas, tarefa da IA) + `interface\publico\perfis.js` (tela `PF`). Os perfis antigos de
`projetos\perfis-roteiro\<id>.json` são copiados para cá na primeira vez (a pasta antiga fica como está).

## `perfil.json` → `video`
| Campo | O que é |
|---|---|
| `formato` | `animado` · `tutorial` · `somente-video` · `video-narracao` · `cortes` · `""` (o programa decide) |
| `orientacao` | `vertical` · `horizontal` · `""` |
| `estilo`, `visual`, `transicao` | ids do `motor\visuais.mjs` (`livre` vale em `estilo`) · `""` = o do formulário/estilo |
| `marca` | id da Minha marca (`projetos\marcas\<id>`) |
| `musica` | id de música do programa ou do usuário · `nenhuma` · `""` |
| `musicaVolume` (0–1), `musicaFixa` | volume da música; fixa = `"musicaVolume": { "normal": v, "narrando": v }` (não abaixa na fala) |
| `volumeEfeitos` (0–1) | vai em `"volumeEfeitos"` do edicao.json |
| `ritmo` (s) | uma cena/troca a cada ~N s |
| `duracao`, `chamadaFinal`, `legenda` | padrão do formulário; `legenda` é texto livre (fonte, tema, quando aparece) |
| `descricao` | como os vídeos do canal são (texto do usuário) |
| `webcam` | `{ arquivo, modo: loop/acompanhar, posicao, formato: retangulo/quadrado/circulo/original, tamanho, borda }` |
| `regras` | `[{ texto, em, deVideo?, pedido? }]` — REGRAS DE EDIÇÃO do canal (o coração do perfil) |
| `arquivos` | `[{ nome, papel: webcam/mascote/logo/material/musica/vinheta/referencia/outro, descricao }]` |
| `modelo` | `{ de: "video-x", em }` quando existe `modelo-edicao.json` |
| `analise` | o que a IA aprendeu com as referências |

## Editar um vídeo com perfil (`pedido.perfilCanal`)
O app já gravou `perfilCanal`/`perfilNome` no pedido e **copiou os arquivos fixos** para `materiais\perfil\` do vídeo
(`pedido.materiaisPerfil`); a webcam do canal vira `pedido.webcam` (`webcam-perfil.*`, o motor põe sozinho) se o formulário
não mandou outra. O "Editar agora" põe no pedido à IA o bloco do perfil (padrão, regras, modelo, arquivos, análise).
- **Quem manda**: CLAUDE.md (formato, safe zones, proibições) > o que o usuário escreveu no roteiro DESTE vídeo > as regras do canal >
  o modelo aprovado > o seu critério. O `pedido.json` já vem com as escolhas da tela, que partiram do perfil.
- **Tela** (`escolherNoForm` no perfis.js): escolher um perfil é uma base nova do formulário. O que o perfil define entra; o que o perfil
  anterior pôs e este não define volta ao padrão da tela; "Nenhum" desfaz. No vídeo animado, **perfil sem estilo = estilo "livre"**
  (nunca o Explicativo da tela): estilo, paleta e transições saem do modelo aprovado, da descrição e das regras do canal.
  Estilo/paleta/transição que o usuário trocou na tela, diferente do perfil, vale por cima dele só naquele vídeo (o pedido à IA diz isso).
- **Modelo aprovado** = base do `edicao.json`: copiar a configuração (legenda, música e volumes, webcam, fundo, transições, motionBlur,
  zooms, assinatura, elementos fixos, ritmo, jeito das cenas) e trocar TODO o conteúdo. Caminhos de arquivo do modelo são relativos à
  pasta do vídeo de onde ele veio: ajustar.
- Na conferência final, cada regra do canal é um item da lista; regra que não deu para seguir vai na última mensagem.
- **Perfil nunca muda o programa**: regra do canal que esbarra num limite do motor (ex.: música baixinha num vídeo sem voz, que o -14 LUFS
  do fim levanta de novo) → fazer o mais próximo no `edicao.json` e explicar o limite na última mensagem. Mudar `motor\` ou `interface\`
  só quando o dono pede mudança para TODOS os vídeos.
- **"⭐ Guardar no perfil"** (caixinha na janela de ajuste): o ajuste vale para os próximos vídeos. Depois de fazer o ajuste, escrever em
  `trabalho\regra-perfil.txt` a REGRA GERAL (1–2 frases, imperativo, sem o conteúdo deste vídeo; ex.: "abaixa a música, tá alta" →
  "Música em 10% o vídeo todo"). O app acrescenta a regra no perfil e troca o modelo aprovado pelo `edicao.json` deste vídeo.

## Criar um perfil (tarefa da IA: tela "✨ Criar perfil com a IA" ou "⭐ Virar perfil" em Meus vídeos)
Entrada no `projetos\perfis\<id>\pedido.json`: `comoSao` (texto do usuário), `deVideo` (perfil nascido de um vídeo pronto: o app já
copiou o edicao.json dele como modelo), `link` (YouTube: o app baixa os primeiros 5 min para `referencias\referencia-link.mp4`),
`piloto` (true no vídeo animado sem `deVideo`). Os vídeos de referência e os arquivos fixos estão no `perfil.json` (`video.arquivos`).
1. Estudar: referências com `node motor\folha.mjs --pasta perfis\<id> --de referencias\<arq> --cada 1` (olhar as folhas de verdade) e
   `node motor\conferir.mjs --de projetos\perfis\<id>\referencias\<arq>` (som); `deVideo`: pedido, roteiro, edicao.json e o
   `trabalho\claude.json` (os ajustes que o usuário pediu mostram o gosto dele → viram regras).
   Referência de terceiros = só a gramática de edição (nada de logo, marca, personagem, rosto, voz, música, texto).
2. Ver o que existe: `node motor\visuais.mjs`, `node motor\premium.mjs`, `node motor\sons.mjs`, `projetos\marcas\*\marca.json`.
   Só ids que existem. (Nunca `node motor\musica.mjs` sem argumentos: grava um arquivo na pasta principal.)
3. Escrever `projetos\perfis\<id>\proposta.json` (UTF-8, JSON válido):
```json
{
  "canal": "1–2 frases: assunto e público",
  "regrasRoteiro": "regras de fala/roteiro do canal (gancho, voz, bordões), se der para deduzir",
  "video": {
    "formato": "video-narracao", "orientacao": "vertical", "estilo": "", "visual": "", "transicao": "",
    "marca": "", "musica": "lofi", "musicaVolume": 0.15, "musicaFixa": false, "volumeEfeitos": 0.5,
    "ritmo": 3, "duracao": "", "chamadaFinal": "", "legenda": "Arial Black, tema clássico, um pouco mais alta que o normal",
    "descricao": "como os vídeos do canal são, em 2–4 frases",
    "webcam": null,
    "regras": ["Uma troca a cada 3 s", "Logo no canto superior direito o vídeo todo", "..."],
    "analise": "tópicos curtos do que foi aprendido nas referências"
  }
}
```
   Campos que não deu para saber: `""` ou `null` (não inventar). `webcam` só se há um arquivo com papel webcam.
   **Regras**: 5 a 15, curtas, no imperativo, uma coisa verificável por regra, sem citar o assunto dos exemplos.
   O que é marca do canal e nenhuma cena faz (mascote animado, moldura, vinheta): criar uma CENA DO USUÁRIO (skill video-animado,
   "CENAS DO USUÁRIO") e citar o id dela numa regra.
4. **Piloto** (`piloto: true`): a pasta `projetos\video-piloto-<id>` já existe com `pedido.json` (`perfilCanal`). Escrever um roteiro curto
   (20–30 s, sem narração, assunto neutro do canal) no `roteiro.txt` e no pedido, pôr no pedido orientação/estilo/visual/transição/música da
   proposta e fazer o vídeo seguindo a skill video-animado e a proposta como se fosse o perfil salvo (arquivos fixos usados: copiar de
   `projetos\perfis\<id>\arquivos\` para `materiais\perfil\` do piloto). Gerar, conferir, criar o .command e copiar o `video_editado.mp4`
   para `projetos\perfis\<id>\piloto.mp4`. O piloto fica em Meus vídeos: o usuário pede ajustes nele com "⭐ Guardar no perfil".
5. Ajuste pedido na tarefa ("Quer mudar alguma coisa no perfil?"): mudar a `proposta.json` (e refazer o piloto se o pedido mexe no visual,
   no som, no ritmo ou nas cenas).

O usuário confere tudo na tela (as regras sugeridas aparecem marcadas) e clica em **Salvar perfil**: a proposta vira o perfil e o
`edicao.json` do piloto vira o modelo aprovado.
