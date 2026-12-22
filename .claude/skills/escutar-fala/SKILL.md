---
name: escutar-fala
description: Reconhece e corrige a fala de vídeos e narrações do VolktraEditor com o Whisper local (palavras.json, correcoes do edicao.json, legenda.srt). Use quando precisar transcrever, legendar, conferir o que foi dito, corrigir palavras erradas da legenda ou achar o tempo de uma fala.
---

# Escutar a fala (Whisper local)

O Claude não ouve o áudio: tudo o que sabe da fala vem do `palavras.json`. Por isso a transcrição precisa ser
conferida com atenção — legenda errada é o erro que o público mais nota.

## Transcrever
```
node motor\transcrever.mjs --pasta video-<nome>
```
- Usa a `narracao` do `edicao.json` se tiver; senão o `video`. No tutorial sem narração: `trabalho\tela.mp4`.
- História com **várias vozes** (`pedido.personagens`): quem reconhece e monta é o `node motor\personagens.mjs --pasta video-X`, com o texto do roteiro na legenda
  (skill **video-animado**, "Várias vozes"). O transcrever não passa por cima do `palavras.json` dele.
- Padrão: `Xenova/whisper-small`, pedaços de 10 s (vídeo de mais de 10 min: 20 s). **Não usar `whisper-base`** (devolve 0 palavras).
- Roda 3 pedaços ao mesmo tempo e **retoma de onde parou** se for interrompido. O fim é o código de saída (0 = ok) e a linha
  `FIM {...}`; nunca procure "erro" no texto da saída (a fala pode ter "errou"). Não rode em segundo plano para esperar depois.
- Pelo "Editar agora" o app já transcreve antes de chamar o Claude: se o `palavras.json` existe e o `trabalho\transcricao.json`
  aponta para o mesmo arquivo, não transcreva de novo.
- Muita música/som de jogo e pouca fala reconhecida → tente `--janela 6` (ou `--janela 10` num vídeo longo).
- Áudio muito baixo (o `conferir.mjs` avisa abaixo de -35 LUFS) → o Whisper perde fala; para narração, passe antes
  pelo aprimorador de voz (skill **audio**) e use o `voz_aprimorada.wav`.

## Conferir palavra por palavra
```
node motor\conferir.mjs --pasta video-<nome> --palavras
```
Mostra o número de cada palavra (o mesmo usado em `correcoes`), os tempos e marca o que é suspeito:
`[longa: tempo duvidoso]`, `[curtíssima]`, `[pausa de X s antes]`.

Compare com o `roteiro.txt` (quando existir): o roteiro é a melhor fonte para nomes e palavras difíceis.

## Corrigir (no `edicao.json` → `correcoes`)
- `"12": "palavra"` troca o texto · `"13": ""` apaga · `"14": { "w": "Tem até", "t0": 37.15, "t1": 37.6 }` troca e retempa.
- Os tempos são os do `palavras.json` (o `narracaoInicio` é somado depois pelo motor).
- Pontuação conta: `,` `.` `!` `?` no fim da palavra **quebram o bloco** da legenda ali. Use isso para cortar a
  legenda nos lugares certos (ex.: `"35": "aplicada,"`).
- Erros típicos do Whisper em PT-BR: nomes próprios e de jogos/marcas, gírias ("mano", "véi"), palavras grudadas
  ou partidas, "né"/"é" trocados, números escritos por extenso, inglês misturado. Palavra repetida no fim de um
  pedaço de 10 s e no começo do seguinte = apagar uma.
- Depois de corrigir, rode `--palavras` de novo para ver o resultado.

## Dúvidas
Nunca invente fala. Se não dá para saber o que foi dito (sem roteiro, palavra estranha, trecho com música alta),
mantenha o mais provável e **liste a dúvida para o usuário com o tempo** (ex.: "aos 12,4 s: 'Alanzoka' ou 'Alan'?").

## Usar a fala para editar
- Os tempos das palavras são a base para os textos que pulam (skill **motion-graphics**): o carimbo entra junto
  com a palavra-chave (`t` = `t0` da palavra + `narracaoInicio`).
- Pausas longas entre palavras = possíveis cortes ou lugar para um texto que pula/whoosh.
