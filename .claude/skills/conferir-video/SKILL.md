---
name: conferir-video
description: Confere um vídeo pronto do VolktraEditor antes de entregar — formato (1080x1920/1920x1080, 30 fps, H.264+AAC), volume -14 LUFS, silêncios, legenda e textos que pulam dentro das safe zones, sobreposições e dados pessoais na tela. Use sempre depois de gerar ou refazer um video_editado.mp4, ou quando pedirem para revisar/checar um vídeo.
---

# Conferir o vídeo pronto

O Claude não assiste nem ouve o vídeo: confere **medindo** (`conferir.mjs`) e **olhando quadros** (`folha.mjs`).
Não diga "pronto" sem os dois.

## 1. Medir
```
node motor\conferir.mjs --pasta video-<nome>
```
Confere resolução, fps, codecs, volume (LUFS), pico, silêncios longos, carimbos sobrepostos/sem final/demais e
se o `legenda.srt` existe. Tudo que aparecer em **AVISOS** precisa ser corrigido ou explicado ao usuário.
Também mede o **ritmo** (`motor\ritmo.mjs`, ~2 s por minuto de vídeo): troca de plano, movimento, fala e som segundo a segundo.
**Trecho parado** (vários segundos sem corte, movimento, fala nem som novo) = onde a pessoa sai do vídeo: pôr ação, texto, zoom ou
cortar. **Plano longo** = mesmo plano parado por muito tempo (mesmo com fala): bom lugar para um corte ou zoom. Só o ritmo:
`node motor\ritmo.mjs --pasta video-<nome> [--de arquivo]` (gráfico por minuto + `trabalho\ritmo.json`).

## 2. Olhar
```
node motor\folha.mjs --pasta video-<nome> --de final --cada 0.75
```
Abra cada `trabalho\folha-final-*.jpg` (Read) e verifique:
- [ ] Legenda legível, centralizada, em y≈1440 (ou a posição pedida), sem cortar letras nas bordas.
- [ ] Legenda não cobre texto do vídeo original (se cobrir → `legenda.desviar` naquele trecho).
- [ ] Textos que pulam cabem na tela, não encostam na legenda e não cobrem o rosto/ação principal.
- [ ] Nada importante nas safe zones (topo 250 px, base 350 px, lateral direita dos botões).
- [ ] Primeiro texto que pula até ~1,5 s (gancho) e final dourado no fim.
- [ ] Fundo borrado/corte bem escolhido (`encaixe`) — nenhuma cabeça cortada.
- [ ] Sem e-mail, senha, telefone ou dado pessoal visível.
Para um instante específico: `node motor\folha.mjs --pasta video-<nome> --de final --t 12.5`.

## 3. Legenda x fala
`node motor\conferir.mjs --pasta video-<nome> --palavras` — leia o texto inteiro de novo procurando palavras sem
sentido, nomes errados e repetições. Compare com o `roteiro.txt` se existir.

## 4. Corrigir e repetir
Ajuste o `edicao.json`, rode o `editar.mjs` (ou `tutorial.mjs`) de novo e repita 1–2. Se o `video_editado.mp4`
estiver aberto em outro programa, o motor avisa e deixa o novo em `trabalho\saida-parcial.mp4`.

## 5. Avisar
Na mensagem final: o que mudou, dúvidas da legenda (com tempo) e os avisos que sobraram.
