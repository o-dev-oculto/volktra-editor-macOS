// =====================================================================================
// VolktraEditor — GERADOR DE ROTEIROS (menu "Roteiro")
// O usuário dá a ideia, o Claude Code dele devolve o texto do roteiro para copiar e colar.
// O roteiro NÃO é guardado (só os PERFIS de roteiro, em roteiro-perfis.mjs): roda numa pasta temporária, sem ferramentas (--tools ""), sem salvar a sessão
// (--no-session-persistence) e o texto só volta para a tela.
// =====================================================================================
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { argsModelo } from './claude-escolha.mjs';
import { lerPerfil, blocoDoPerfil } from './roteiro-perfis.mjs';
import { lerJsonKit } from '../motor/premium.mjs';
import { WINDOWS, matarArvore } from '../motor/plataforma.mjs';

// banco de ganchos e chamadas finais do Kit Premium (premium\\ganchos.json): entra no prompt como inspiração
function blocoGanchos() {
  const g = lerJsonKit('ganchos.json');
  if (!g?.ganchos?.length) return '';
  return ['BANCO DE GANCHOS QUE FUNCIONAM (inspiração: adapte ao assunto, não copie igual; ___ = complete):',
    ...g.ganchos.map((x) => `- [${x.cat}] ${x.txt}`), 'CHAMADAS FINAIS QUE FUNCIONAM:', ...(g.chamadas || []).map((x) => `- [${x.cat}] ${x.txt}`)].join('\n');
}

const TIPOS = {
  fala: 'vídeo curto em que a própria pessoa fala para a câmera',
  narracao: 'narração em off (a pessoa grava só a voz) por cima de imagens/vídeos',
  animado: 'vídeo animado/explicativo feito do zero (motion graphics, textos e ícones na tela)',
  tutorial: 'tutorial com gravação de tela, passo a passo',
};
const TONS = {
  informativo: 'informativo e direto', engracado: 'engraçado e leve', polemico: 'polêmico, que gera comentário',
  inspirador: 'inspirador/motivacional', vendas: 'de vendas (persuasivo, com oferta e chamada para comprar)', curiosidade: 'de curiosidade/mistério',
};
const DURACOES = { 15: '15 segundos (~40 palavras)', 30: '30 segundos (~80 palavras)', 60: '1 minuto (~150 palavras)', 90: '1 minuto e meio (~220 palavras)', 180: '3 minutos (~450 palavras)', 600: '8 a 10 minutos (vídeo longo do YouTube)' };

function montarPrompt(d, perfil = null) {
  const tipo = TIPOS[d.tipo] || TIPOS.fala;
  const tom = TONS[d.tom] || TONS.informativo;
  const dur = DURACOES[d.duracao] || DURACOES[30];
  return [
    'Você é roteirista de vídeos para redes sociais (Reels, TikTok, YouTube Shorts, Kwai e YouTube). Escreva em português do Brasil.',
    'Não use ferramentas: responda só com o roteiro, pronto para o usuário copiar e colar.',
    '',
    `IDEIA DO USUÁRIO: «${String(d.ideia).slice(0, 4000)}»`,
    `Tipo de vídeo: ${tipo}. Tom: ${tom}. Duração: ${dur}.`,
    d.publico ? `Público: ${String(d.publico).slice(0, 300)}.` : '',
    d.chamada ? `Chamada final que o usuário quer: «${String(d.chamada).slice(0, 200)}».` : perfil ? 'Termine com uma chamada para ação no mesmo jeito dos textos-modelo do canal.' : 'Termine com uma chamada para ação que combine com o assunto (comentar, seguir, salvar ou comprar).',
    '',
    perfil ? blocoDoPerfil(perfil) : '',
    '',
    d.gancho ? `Gancho que o usuário escolheu (adapte ao assunto): «${String(d.gancho).slice(0, 200)}».` : '',
    blocoGanchos(),
    '',
    perfil ? 'Regras gerais (quando o perfil do canal mandar diferente, vale o perfil):' : 'Regras de roteiro que funcionam:',
    '- GANCHO nos primeiros 1,5 segundos: uma frase curta que prende (pergunta, promessa, número ou afirmação forte). Nada de "oi, gente".',
    '- Frases curtas, faladas, fáceis de ler em voz alta. Uma ideia por frase. Ritmo: algo novo a cada 3 a 6 segundos.',
    '- Respeite a duração pedida (conte as palavras).',
    '- Se citar números, leis, preços ou datas, marque com [CONFERIR] para o usuário verificar.',
    '',
    'FORMATO DA RESPOSTA (texto simples, sem tabelas, sem markdown com # ou **):',
    'TÍTULO: <título curto do vídeo>',
    '',
    'ROTEIRO:',
    perfil ? '<o texto que vai ser falado/mostrado, no formato dos textos-modelo do canal; se eles não tiverem formato próprio, em blocos curtos com o tempo aproximado, ex.: [0:00–0:03] ...>'
      : '<o texto que vai ser falado/mostrado, em blocos curtos, cada bloco com o tempo aproximado, ex.: [0:00–0:03] ...>',
    d.tipo === 'animado' || d.tipo === 'tutorial' || d.tipo === 'narracao'
      ? '<em cada bloco, numa linha começando com "Na tela:", diga o que aparece (texto grande, ícone, cena, passo)>' : '<em cada bloco, numa linha começando com "Na tela:", sugira o texto que pula na tela ou o corte>',
    '',
    'LEGENDA DO POST:',
    '<2 a 4 linhas para a descrição do post>',
    '',
    'HASHTAGS:',
    '<8 a 12 hashtags em uma linha>',
  ].join('\n').replace(/\n{3,}/g, '\n\n');
}

const ocupados = new Map(); // um pedido por vez em cada tipo (roteiro, ideias, seo...)

// Pergunta qualquer coisa ao Claude Code do usuário, SEM ferramentas e sem salvar sessão (pasta temporária).
// Usado pelo gerador de roteiro e pela área YouTube (ideias parecidas, títulos, respostas).
// opções: { modelo, chave (trava: um por vez), aoCancelar(matar), aoEvento(ev), etapas: { pensando, escrevendo } }
export function perguntarClaude(prompt, { modelo: m = '', chave = 'roteiro', aoCancelar, aoEvento = () => {}, etapas = {} } = {}) {
  if (ocupados.has(chave)) return Promise.reject(new Error('O Claude ainda está respondendo o pedido anterior. Espere terminar.'));
  return new Promise((ok, falha) => {
    // modelo do pedido (vazio = a escolha guardada da tela) + o esforço escolhido
    const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
      '--tools', '""', '--no-session-persistence', ...argsModelo(m || '')];
    // pasta temporária: não carrega o CLAUDE.md do projeto nem grava nada nele
    const proc = spawn('claude', args, { cwd: os.tmpdir(), shell: true, windowsHide: true, detached: !WINDOWS, env: { ...process.env } });
    ocupados.set(chave, proc);
    const solta = () => { if (ocupados.get(chave) === proc) ocupados.delete(chave); };
    aoEvento({ tipo: 'etapa', txt: 'Chamando o Claude...' });
    let resto = '', escrito = '', final = '', erro = '', acabou = false, pensando = false, escrevendo = false, falhou = false;
    const matar = () => { if (acabou) return; matarArvore(proc); };
    const limite = setTimeout(() => { matar(); falha(new Error('O Claude demorou demais para responder. Tente de novo.')); }, 5 * 60_000);
    aoCancelar?.(matar);
    proc.stdout.on('data', (b) => {
      resto += b.toString('utf8');
      const linhas = resto.split('\n'); resto = linhas.pop();
      for (const l of linhas) {
        let j; try { j = JSON.parse(l); } catch { continue; }
        if (j.type === 'system' && j.subtype === 'init') aoEvento({ tipo: 'etapa', txt: `Claude conectado${j.model ? ` (${j.model})` : ''}` });
        if (j.type === 'stream_event') {
          const ev = j.event || {};
          if (ev.type === 'content_block_start' && ev.content_block?.type === 'thinking' && !pensando) { pensando = true; aoEvento({ tipo: 'etapa', txt: etapas.pensando || 'Pensando...' }); }
          if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') {
            if (!escrevendo) { escrevendo = true; aoEvento({ tipo: 'etapa', txt: etapas.escrevendo || 'Escrevendo...' }); }
            escrito += ev.delta.text; aoEvento({ tipo: 'texto', delta: ev.delta.text });
          }
        }
        // sem pedaços (versão antiga do Claude Code): a mensagem inteira chega de uma vez
        if (j.type === 'assistant' && !escrevendo) for (const c of j.message?.content || []) {
          if (c.type === 'text' && c.text) { escrevendo = true; escrito += c.text; aoEvento({ tipo: 'texto', delta: c.text }); }
        }
        if (j.type === 'result') { final = j.result || ''; falhou = !!j.is_error; }
      }
    });
    proc.stderr.on('data', (b) => { erro += b.toString('utf8'); });
    proc.on('error', (e) => { acabou = true; solta(); clearTimeout(limite); falha(e); });
    proc.on('close', (codigo) => {
      acabou = true; solta(); clearTimeout(limite);
      const texto = (final || escrito).trim();
      if (codigo === 0 && !falhou && texto) return ok(texto);
      const t = erro + texto;
      if (/not logged in|\/login|authentication|invalid api key|oauth/i.test(t)) return falha(new Error('O Claude Code não está conectado à sua conta. Abra um terminal, digite  claude  e entre com a sua conta.'));
      if (/usage limit|rate limit|limit reached|quota|overloaded/i.test(t)) return falha(new Error('O limite de uso da sua conta Claude acabou por agora (ou o serviço está ocupado). Espere um pouco.'));
      if (/not recognized|não é reconhecido|ENOENT/i.test(t)) return falha(new Error('Não encontrei o Claude Code neste computador. Rode o "Instalar VolktraEditor.command".'));
      falha(new Error(t.trim().slice(0, 400) || `O Claude parou sem responder (código ${codigo}).`));
    });
    proc.stdin.end(prompt);
  });
}

// d = { ideia, tipo, tom, duracao, publico, chamada, modelo, perfil (id do perfil de roteiro, opcional) }  → Promise<texto>
// aoEvento(ev) recebe o andamento ao vivo (para a janela da tela):
//   { tipo: 'etapa', txt }  ·  { tipo: 'texto', delta }  (pedaço do roteiro sendo escrito)
export function gerarRoteiro(d, aoCancelar, aoEvento = () => {}) {
  if (!String(d.ideia || '').trim()) return Promise.reject(new Error('Escreva a ideia do vídeo.'));
  if (ocupados.has('roteiro')) return Promise.reject(new Error('Já estou escrevendo um roteiro. Espere terminar.'));
  const perfil = d.perfil ? lerPerfil(d.perfil) : null;
  if (d.perfil && !perfil) return Promise.reject(new Error('Esse perfil de roteiro não existe mais. Escolha outro.'));
  return perguntarClaude(montarPrompt(d, perfil), { modelo: d.modelo, chave: 'roteiro', aoCancelar, aoEvento,
    etapas: { pensando: 'Pensando no gancho e na estrutura...', escrevendo: 'Escrevendo o roteiro...' } });
}
