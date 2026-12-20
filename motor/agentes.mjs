// =====================================================================================
// VolktraEditor — AGENTS.md (as regras do projeto para as IAs que não são o Claude Code: Codex, Antigravity, Gemini CLI...)
//   node motor\agentes.mjs            gera o AGENTS.md da pasta principal
//   node motor\agentes.mjs --conferir só diz se o AGENTS.md está em dia (sai com 1 se não estiver)
//
// A FONTE continua sendo o CLAUDE.md + .claude\skills\ (o Claude Code só acha as skills lá). O AGENTS.md é curto de propósito
// (o Antigravity corta arquivos de regras grandes): manda ler o CLAUDE.md, explica o que muda para outra IA e lista as skills
// (nome, quando usar e o caminho), lidas do "name"/"description" de cada SKILL.md. Skill nova ou descrição mudada = rodar de novo.
// Roda sozinho no motor\empacotar.mjs. Não rodar no computador do cliente (o AGENTS.md é do pacote: mudar ele lá vira "conflito" na atualização).
// =====================================================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PASTA_SKILLS = path.join(RAIZ, '.claude', 'skills');
const ARQ = path.join(RAIZ, 'AGENTS.md');

/** frontmatter simples (name/description) de um SKILL.md */
function lerSkill(pasta) {
  const t = fs.readFileSync(path.join(PASTA_SKILLS, pasta, 'SKILL.md'), 'utf8').replace(/^\uFEFF/, '');
  const m = t.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const campo = (k) => m?.[1].match(new RegExp(`^${k}:\\s*(.*)$`, 'm'))?.[1].trim().replace(/^["']|["']$/g, '') || '';
  return { nome: campo('name') || pasta, desc: campo('description'), refer: fs.existsSync(path.join(PASTA_SKILLS, pasta, 'referencia.md')) };
}

export function gerarAgentes() {
  const skills = fs.readdirSync(PASTA_SKILLS, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(PASTA_SKILLS, d.name, 'SKILL.md'))).map((d) => ({ pasta: d.name, ...lerSkill(d.name) }));
  // a descrição completa fica no SKILL.md: aqui só a 1ª frase (o arquivo tem que continuar curto)
  const curta = (d) => { const s = d.split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚ])/)[0]; return s.length > 260 ? s.slice(0, 257) + '...' : s; };
  return [
    '# VolktraEditor — instruções para assistentes de IA',
    '',
    '<!-- Gerado por motor\\agentes.mjs a partir do CLAUDE.md e de .claude\\skills\\. Não edite à mão: mude lá e rode o script. -->',
    '',
    'Este projeto foi escrito para o Claude Code, mas vale igual para qualquer assistente (Codex, Antigravity, Gemini CLI...).',
    '',
    '**Esta é a versão para Mac.** Onde o `CLAUDE.md`, as skills ou os docs escrevem `motor\\animado.mjs` ou `projetos\\video-X\\`,',
    'use barra normal: `motor/animado.mjs`, `projetos/video-X/` (no terminal, `\\` não separa pastas).',
    '',
    '## Antes de qualquer tarefa',
    '1. **Leia o arquivo `CLAUDE.md` inteiro** (pasta principal). Ele é o arquivo de regras deste projeto: formato dos vídeos,',
    '   legenda, áudio, pastas, o que é proibido (IA paga externa, Python, caminho fixo de disco) e o mapa das áreas.',
    '2. Onde o `CLAUDE.md` ou as skills dizem "o Claude", entenda **você**.',
    '3. Quando o `CLAUDE.md` mandar ler o arquivo de uma área (`.claude\\docs\\*.md`, `premium\\docs\\kit.md`), leia antes de mexer nela.',
    '',
    '## Skills (guias de como fazer cada tipo de trabalho)',
    'Não existe ferramenta "Skill" aqui: **"use a skill X" = leia `.claude\\skills\\X\\SKILL.md`** (e o `referencia.md` da mesma pasta',
    'quando ela mandar). Leia a skill do tipo de trabalho ANTES de começar.',
    '',
    '| Skill | Quando usar | Arquivo |',
    '|---|---|---|',
    ...skills.map((s) => `| ${s.nome} | ${curta(s.desc).replace(/\|/g, '/')} | \`.claude\\skills\\${s.pasta}\\SKILL.md\`${s.refer ? ' (+ referencia.md)' : ''} |`),
    '',
    '## O que muda para quem não é o Claude Code',
    '- Os nomes de ferramenta citados nas skills (Read, Write, Edit, Bash, PowerShell, Glob, Grep) são os do Claude Code: use a sua',
    '  ferramenta equivalente (ler arquivo, escrever, editar, rodar comando, procurar).',
    '- "Olhar a folha" (`node motor\\folha.mjs ...` gera imagens .png dos quadros do vídeo): abra a imagem e OLHE de verdade antes de',
    '  dizer que está certo. Se você não consegue ver imagens, diga isso na última mensagem.',
    '- Chamado pelo botão "Editar agora": comandos só `node` (os scripts do motor).',
    '- Atalhos `.command` precisam de quebra de linha LF e permissão de executável (`fs.chmodSync(arquivo, 0o755)`).',
    '',
  ].join('\n').split('\n').map((l) => (/versão para|barra normal/.test(l) ? l : l.replace(/\\(?=[\w*.])/g, '/'))).join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const novo = gerarAgentes();
  const atual = fs.existsSync(ARQ) ? fs.readFileSync(ARQ, 'utf8') : '';
  if (process.argv.includes('--conferir')) {
    console.log(novo === atual ? 'AGENTS.md em dia.' : 'AGENTS.md DESATUALIZADO: rode  node motor\\agentes.mjs');
    process.exit(novo === atual ? 0 : 1);
  }
  if (novo !== atual) fs.writeFileSync(ARQ, novo, 'utf8');
  console.log(`AGENTS.md ${novo === atual ? 'já estava em dia' : 'gerado'} (${novo.length} caracteres).`);
}
