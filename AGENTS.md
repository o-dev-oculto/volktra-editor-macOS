# VolktraEditor — instruções para assistentes de IA

<!-- Gerado por motor/agentes.mjs a partir do CLAUDE.md e de .claude/skills/. Não edite à mão: mude lá e rode o script. -->

Este projeto foi escrito para o Claude Code, mas vale igual para qualquer assistente (Codex, Antigravity, Gemini CLI...).

**Esta é a versão para Mac.** Onde o `CLAUDE.md`, as skills ou os docs escrevem `motor\animado.mjs` ou `projetos\video-X\`,
use barra normal: `motor/animado.mjs`, `projetos/video-X/` (no terminal, `\` não separa pastas).

## Antes de qualquer tarefa
1. **Leia o arquivo `CLAUDE.md` inteiro** (pasta principal). Ele é o arquivo de regras deste projeto: formato dos vídeos,
   legenda, áudio, pastas, o que é proibido (IA paga externa, Python, caminho fixo de disco) e o mapa das áreas.
2. Onde o `CLAUDE.md` ou as skills dizem "o Claude", entenda **você**.
3. Quando o `CLAUDE.md` mandar ler o arquivo de uma área (`.claude/docs/*.md`, `premium/docs/kit.md`), leia antes de mexer nela.

## Skills (guias de como fazer cada tipo de trabalho)
Não existe ferramenta "Skill" aqui: **"use a skill X" = leia `.claude/skills/X/SKILL.md`** (e o `referencia.md` da mesma pasta
quando ela mandar). Leia a skill do tipo de trabalho ANTES de começar.

| Skill | Quando usar | Arquivo |
|---|---|---|
| audio | Áudio do VolktraEditor — aprimorar a narração (voz.mjs), efeitos sonoros e música gerados por código, ducking (som abaixa na fala) e volume -14 LUFS. | `.claude/skills/audio/SKILL.md` |
| carrossel | Cria carrossel/post em imagens do VolktraEditor (Instagram feed 4:5, Stories/TikTok foto 9:16) — escreve os slides a partir do assunto, escolhe o tipo de cada slide (capa, texto, lista, passos, número, citação, comparação, imagem, final), gera carrossel/01.... | `.claude/skills/carrossel/SKILL.md` (+ referencia.md) |
| conferir-video | Confere um vídeo pronto do VolktraEditor antes de entregar — formato (1080x1920/1920x1080, 30 fps, H.264+AAC), volume -14 LUFS, silêncios, legenda e textos que pulam dentro das safe zones, sobreposições e dados pessoais na tela. | `.claude/skills/conferir-video/SKILL.md` |
| cortes | Transforma um vídeo longo (live, podcast, aula, entrevista) em vários vídeos curtos 9:16 do VolktraEditor — transcreve, escolhe os melhores trechos (gancho, ideia completa), enquadra, põe textos que pulam e chamada final, gera cortes/NN-titulo.mp4 + .srt + ... | `.claude/skills/cortes/SKILL.md` (+ referencia.md) |
| editar-video | Edita um vídeo do VolktraEditor de ponta a ponta (formatos "somente vídeo" e "vídeo + narração") — monta o edicao.json, transcreve, corrige a legenda, escolhe os textos que pulam, gera o video_editado.mp4, confere e cria o atalho .command. | `.claude/skills/editar-video/SKILL.md` (+ referencia.md) |
| escutar-fala | Reconhece e corrige a fala de vídeos e narrações do VolktraEditor com o Whisper local (palavras.json, correcoes do edicao.json, legenda.srt). | `.claude/skills/escutar-fala/SKILL.md` |
| motion-graphics | Animações e grafismos do VolktraEditor — textos que pulam (carimbos), zoom de impacto, flash final, legenda animada (temas e destaque) e, nos tutoriais, câmera, setas, cliques, destaques e borrões. | `.claude/skills/motion-graphics/SKILL.md` |
| video-animado | Cria um vídeo animado do ZERO no VolktraEditor (tipo "animado") — e cria CENAS NOVAS na biblioteca do usuário (cenas\, 2D ou 3D) quando o roteiro pede algo que nenhuma cena faz (ex.: um sistema solar em 3D), reaproveitadas nos próximos vídeos — explicativo/... | `.claude/skills/video-animado/SKILL.md` (+ referencia.md) |
| video-tutorial | Transforma gravações de tela em vídeo tutorial do VolktraEditor (tipo "tutorial": janela verde, PASSO N DE X, câmera com zoom, setas, cliques, destaques, borrão de dados pessoais). | `.claude/skills/video-tutorial/SKILL.md` (+ referencia.md) |

## O que muda para quem não é o Claude Code
- Os nomes de ferramenta citados nas skills (Read, Write, Edit, Bash, PowerShell, Glob, Grep) são os do Claude Code: use a sua
  ferramenta equivalente (ler arquivo, escrever, editar, rodar comando, procurar).
- "Olhar a folha" (`node motor/folha.mjs ...` gera imagens .png dos quadros do vídeo): abra a imagem e OLHE de verdade antes de
  dizer que está certo. Se você não consegue ver imagens, diga isso na última mensagem.
- Chamado pelo botão "Editar agora": comandos só `node` (os scripts do motor).
- Atalhos `.command` precisam de quebra de linha LF e permissão de executável (`fs.chmodSync(arquivo, 0o755)`).
