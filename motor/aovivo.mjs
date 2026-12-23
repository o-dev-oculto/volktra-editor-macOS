// =====================================================================================
// VolktraEditor — ACOMPANHAR UMA LIVE AO VIVO (Cortes para Shorts)
// Uso (na pasta principal do VolktraEditor):
//   node motor\aovivo.mjs --pasta video-NOME --link URL      grava a live (a partir de AGORA) e reconhece a fala em blocos
//   node motor\aovivo.mjs --pasta video-NOME --juntar        junta os pedaços já gravados em ao-vivo.mp4 (para os cortes)
//   node motor\aovivo.mjs --pasta video-NOME --parar         pede para parar de gravar (a gravação termina e junta tudo)
//
// Como funciona (sem IA):
//  - o yt-dlp dá os endereços da transmissão (YouTube: vídeo e áudio separados; Twitch/Kick: um só) e o ffmpeg grava em
//    pedaços de 30 s (aovivo\seg_NNNNN.ts) sem recodificar. A lista dos pedaços FECHADOS fica em aovivo\lista-N.csv.
//  - a conexão caiu / o endereço venceu (o YouTube troca a cada ~6 h): pega endereços novos e continua (os pedaços seguem a
//    numeração; o tempo é a soma da duração de cada pedaço). Sem internet no meio da live: continua tentando por até 30 min
//    ("semConexao" no estado) — só encerra quando o site CONFIRMA que a live acabou, ou se pedirem para parar.
//  - a cada ~5 min gravados, reconhece a fala daquele bloco (transcrever.mjs numa pasta temporária) e acrescenta no
//    palavras.json do projeto com o tempo certo (tempo do ao-vivo.mp4).
//  - live acabou (ou pediram para parar): reconhece o resto, junta tudo em ao-vivo.mp4 e apaga os pedaços.
//  - estado em trabalho\aovivo.json (a tela acompanha). Parar = arquivo trabalho\aovivo-parar (o servidor cria).
//  - rodar de novo na mesma pasta CONTINUA (depois de o programa ser fechado no meio).
// Não grava o que já passou da live: só a partir do momento em que começa.
// =====================================================================================
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { exigirFfmpeg, resolverPasta } from './dependencias.mjs';
import { garantirYtDlp, EXE as YTDLP, info as infoLink } from './ytdlp.mjs';
import { gravarChatAoVivo, converterChatAoVivo } from './chat.mjs';

const FFMPEG = exigirFfmpeg();
const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const PEDACO = 30;   // segundos por pedaço gravado
export const BLOCO_FALA = 300; // reconhece a fala a cada 5 min gravados
const ESPERA_VOLTAR = 30 * 60_000; // quanto insiste em voltar para a live depois de uma queda
// respostas do site que querem dizer "não está mais no ar" (o resto é internet fora, site lento, limite de acessos: vale insistir)
const ACABOU = /not currently live|is offline|has ended|recording is not available|video (is )?unavailable|has been removed|private video|é privado|não existe mais|só para membros/i;

const pastaSeg = (pasta) => path.join(pasta, 'aovivo');
const arqEstado = (pasta) => path.join(pasta, 'trabalho', 'aovivo.json');
export const arqParar = (pasta) => path.join(pasta, 'trabalho', 'aovivo-parar');
export function lerEstado(pasta) { try { return JSON.parse(fs.readFileSync(arqEstado(pasta), 'utf8')); } catch { return null; } }
function gravarEstado(pasta, e) {
  fs.mkdirSync(path.dirname(arqEstado(pasta)), { recursive: true });
  e.atualizadoEm = new Date().toISOString();
  fs.writeFileSync(arqEstado(pasta) + '.tmp', JSON.stringify(e, null, 1));
  fs.renameSync(arqEstado(pasta) + '.tmp', arqEstado(pasta));
}

/** pedaços FECHADOS, em ordem, com o tempo de cada um no vídeo final (soma das durações) */
export function pedacos(pasta) {
  const dir = pastaSeg(pasta);
  if (!fs.existsSync(dir)) return [];
  const listas = fs.readdirSync(dir).filter((f) => /^lista-\d+\.csv$/.test(f)).sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0]);
  const lista = [];
  for (const l of listas) {
    const parte = +l.match(/\d+/)[0];
    for (const linha of fs.readFileSync(path.join(dir, l), 'utf8').split(/\r?\n/)) {
      const [arq, a, b] = linha.split(',');
      if (!arq || !fs.existsSync(path.join(dir, arq))) continue;
      const dur = +b - +a;
      if (dur > 0.2) lista.push({ arq, dur, parte });
    }
  }
  let t = 0;
  for (const p of lista) { p.ini = +t.toFixed(3); t += p.dur; p.fim = +t.toFixed(3); }
  return lista;
}

/** chat gravado ao vivo → tempo do ao-vivo.mp4 (usa quando cada parte começou: estado.partes) */
export function atualizarChat(pasta) {
  const e = lerEstado(pasta); if (!e?.partes?.length) return null;
  const ps = pedacos(pasta);
  const partes = e.partes.map((p) => {
    const dela = ps.filter((x) => x.parte === p.n);
    return dela.length ? { inicioMs: p.inicioMs, ini: dela[0].ini, fim: dela.at(-1).fim } : (e.partesTempo || []).find((x) => x.inicioMs === p.inicioMs);
  }).filter(Boolean);
  return converterChatAoVivo(pasta, partes);
}

/** junta os pedaços fechados em <saida> (cópia, sem recodificar). Devolve a duração em segundos. */
export function juntar(pasta, saida = path.join(pasta, 'ao-vivo.mp4')) {
  const ps = pedacos(pasta);
  if (!ps.length) throw new Error('Ainda não há nada gravado.');
  juntarLista(pasta, ps, saida);
  return ps.at(-1).fim;
}
function juntarLista(pasta, ps, saida) {
  const lista = path.join(pastaSeg(pasta), 'juntar-' + path.basename(saida) + '.txt');
  fs.writeFileSync(lista, ps.map((p) => `file '${path.join(pastaSeg(pasta), p.arq).replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
  const tmp = saida.replace(/\.mp4$/, '.parcial.mp4');
  const r = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lista,
    '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-bsf:a', 'aac_adtstoasc', '-movflags', '+faststart', tmp], { maxBuffer: 1 << 24 });
  if (r.status !== 0) throw new Error('Não consegui juntar a gravação: ' + String(r.stderr).slice(-300));
  fs.renameSync(tmp, saida);
  fs.rmSync(lista, { force: true });
}

/** endereços da transmissão (1 = vídeo+áudio juntos; 2 = vídeo e áudio separados) */
function enderecos(link) {
  const r = spawnSync(YTDLP, ['-g', '--no-warnings', '--no-playlist', '-f', 'bv*[height<=1080][vcodec^=avc1]+ba/bv*[height<=1080]+ba/b[height<=1080]/b', link], { encoding: 'utf8', maxBuffer: 1 << 22, windowsHide: true });
  const urls = String(r.stdout || '').split(/\r?\n/).filter((l) => /^https?:\/\//.test(l));
  if (!urls.length) throw new Error(String(r.stderr || 'não achei a transmissão').trim().split('\n').at(-1).slice(0, 300));
  return urls.slice(0, 2);
}

// ------------------------------------------------------------------ gravação + fala
async function acompanhar(pasta, link) {
  await garantirYtDlp();
  const dir = pastaSeg(pasta);
  fs.mkdirSync(dir, { recursive: true });
  fs.rmSync(arqParar(pasta), { force: true });
  const antes = lerEstado(pasta) || {};
  const e = {
    status: 'gravando', link, inicio: antes.inicio || new Date().toISOString(), quedas: antes.quedas || 0,
    gravadoSeg: 0, transcritoSeg: antes.transcritoSeg || 0, palavras: antes.palavras || 0,
    erro: null, pid: process.pid, partes: antes.partes || [],
  };
  // chat da live (YouTube: yt-dlp live_chat; Twitch: chat público por IRC) — sinal de momento bom para os cortes
  const chatAoVivo = gravarChatAoVivo({ pasta, link, log: (...a) => console.log(new Date().toLocaleTimeString('pt-BR'), ...a) });
  // prévia (1º minuto em MP4) para a tela mostrar o quadro e o usuário marcar a webcam enquanto a live continua
  const previa = path.join(dir, 'previa.mp4');
  const atualizar = () => {
    const ps = pedacos(pasta); e.gravadoSeg = ps.at(-1)?.fim || 0; e.pedacos = ps.length;
    if (!fs.existsSync(previa) && ps.length >= 2) { try { juntarLista(pasta, ps.slice(0, 2), previa); e.previa = 'aovivo/previa.mp4'; } catch {} }
    gravarEstado(pasta, e);
  };
  atualizar();
  const log = (...a) => console.log(new Date().toLocaleTimeString('pt-BR'), ...a);
  const pedirParar = () => fs.existsSync(arqParar(pasta));
  const BLOCO = +(process.argv[process.argv.indexOf('--bloco') + 1]) > 0 && process.argv.includes('--bloco') ? +process.argv[process.argv.indexOf('--bloco') + 1] : BLOCO_FALA;

  // reconhecimento da fala: roda em paralelo com a gravação, um bloco por vez
  let falando = null;
  const proximaFala = (final = false) => {
    if (falando) return;
    const ps = pedacos(pasta).filter((p) => p.ini >= e.transcritoSeg - 0.01);
    const total = ps.reduce((s, p) => s + p.dur, 0);
    if (!ps.length || (!final && total < BLOCO)) return;
    falando = reconhecer(pasta, ps, e, log).catch((err) => { log('Fala: ' + err.message); e.erroFala = err.message; }).finally(() => { falando = null; atualizar(); });
  };

  let primeira = true, noAr = null; // noAr: true/false = o site respondeu; null = não deu para saber
  let caiuEm = 0, tentativas = 0, negativas = 0;
  while (!pedirParar()) {
    let urls;
    try {
      // voltando de uma queda: confere antes se ela ainda está no ar (se acabou, o endereço já seria o da gravação inteira)
      if (!primeira && noAr === null) noAr = (await infoLink(link)).aoVivo;
      if (!primeira && noAr === false) { log('A live acabou.'); break; }
      urls = enderecos(link);
    } catch (err) {
      if (primeira) {
        try { noAr = (await infoLink(link)).aoVivo; } catch {}
        if (noAr === false) { log('A live não está mais no ar.'); break; }
        e.status = 'erro'; e.erro = 'Não consegui abrir a live: ' + err.message; gravarEstado(pasta, e); process.exit(1);
      }
      noAr = null; caiuEm ||= Date.now(); tentativas++;
      if (ACABOU.test(err.message) && ++negativas >= 3) { log('A live não está mais no ar.'); break; }
      if (Date.now() - caiuEm > ESPERA_VOLTAR) { log('Não consegui voltar para a live em 30 min: encerrando com o que foi gravado.'); break; }
      const espera = Math.min(30, 5 * 2 ** (tentativas - 1)); // 5, 10, 20, 30, 30... s
      log(`Ainda sem a live (${err.message}). Tentando de novo em ${espera} s...`);
      e.semConexao = true; atualizar(); proximaFala();
      for (let s = 0; s < espera && !pedirParar(); s++) await new Promise((ok) => setTimeout(ok, 1000));
      continue;
    }
    primeira = false; e.semConexao = false; caiuEm = tentativas = negativas = 0;
    const n = fs.readdirSync(dir).filter((f) => /^lista-\d+\.csv$/.test(f)).length;
    const inicioNum = fs.readdirSync(dir).filter((f) => /^seg_\d+\.ts$/.test(f)).length;
    const ent = urls.flatMap((u) => ['-thread_queue_size', '4096', '-rw_timeout', '15000000', '-i', u]);
    const mapa = urls.length > 1 ? ['-map', '0:v:0', '-map', '1:a:0'] : ['-map', '0:v:0', '-map', '0:a:0?'];
    log(`Gravando (parte ${n + 1})...`);
    e.partes.push({ n, inicioMs: Date.now() }); gravarEstado(pasta, e);
    const ff = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', ...ent, ...mapa, '-c', 'copy', '-f', 'segment', '-segment_time', String(PEDACO),
      '-segment_format', 'mpegts', '-segment_start_number', String(inicioNum), '-segment_list', path.join(dir, `lista-${n}.csv`), '-segment_list_type', 'csv',
      path.join(dir, 'seg_%05d.ts')], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
    let errTxt = ''; ff.stderr.on('data', (d) => { errTxt = (errTxt + d).slice(-2000); });
    const fim = new Promise((ok) => ff.on('close', ok));
    // enquanto grava: atualiza o estado, reconhece a fala, confere se pediram para parar
    let fechou = false, parando = false; fim.then(() => { fechou = true; });
    while (!fechou) {
      await new Promise((ok) => setTimeout(ok, 2000));
      atualizar(); proximaFala();
      if (pedirParar() && !fechou && !parando) { parando = true; log('Parando...'); try { ff.stdin.write('q'); } catch {} setTimeout(() => { if (!fechou) ff.kill(); }, 15000); }
    }
    atualizar();
    if (pedirParar()) break;
    // caiu: a live continua? então volta a gravar (endereço novo)
    noAr = null; try { noAr = (await infoLink(link)).aoVivo; } catch {}
    if (noAr === false) { log('A live acabou.'); break; }
    e.quedas++; log('A gravação parou (' + (errTxt.trim().split('\n').at(-1) || 'sem motivo') + '). Voltando em 5 s...');
    gravarEstado(pasta, e);
    await new Promise((ok) => setTimeout(ok, 5000));
  }

  // fim: reconhece o resto, junta tudo e apaga os pedaços
  e.status = 'encerrando'; e.semConexao = false; gravarEstado(pasta, e);
  chatAoVivo.parar();
  while (falando) await falando;
  proximaFala(true); while (falando) await falando;
  try {
    const dur = juntar(pasta);
    try { const c = atualizarChat(pasta); if (c) log(`Chat: ${c.total} mensagens`); } catch {}
    const ps = pedacos(pasta);
    // guarda os tempos das partes (os pedaços vão ser apagados)
    e.partesTempo = e.partes.map((p) => { const d = ps.filter((x) => x.parte === p.n); return d.length ? { inicioMs: p.inicioMs, ini: d[0].ini, fim: d.at(-1).fim } : null; }).filter(Boolean);
    if (Math.abs(dur - (ps.at(-1)?.fim || 0)) < 1) { for (const p of ps) fs.rmSync(path.join(pastaSeg(pasta), p.arq), { force: true }); }
    e.status = 'encerrada'; e.fimEm = new Date().toISOString(); e.gravadoSeg = dur;
    fs.rmSync(previa, { force: true }); e.previa = null;
    log(`Live gravada: ${(dur / 60).toFixed(1)} min em ao-vivo.mp4`);
  } catch (err) { e.status = 'erro'; e.erro = err.message; }
  fs.rmSync(arqParar(pasta), { force: true });
  gravarEstado(pasta, e);
  process.exit(e.status === 'encerrada' ? 0 : 1);
}

/** reconhece a fala dos pedaços ps (bloco) e acrescenta no palavras.json do projeto */
async function reconhecer(pasta, ps, e, log) {
  const tmp = path.join(pasta, 'trabalho', 'aovivo-fala');
  fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  fs.writeFileSync(path.join(tmp, 'lista.txt'), ps.map((p) => `file '${path.join(pastaSeg(pasta), p.arq).replace(/\\/g, '/')}'`).join('\n'));
  const r = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', path.join(tmp, 'lista.txt'), '-vn', '-ac', '1', '-ar', '16000', path.join(tmp, 'bloco.wav')]);
  if (r.status !== 0) throw new Error('não consegui ler o áudio do bloco');
  const ini = ps[0].ini, fimB = ps.at(-1).fim;
  log(`Reconhecendo a fala de ${(ini / 60).toFixed(1)} a ${(fimB / 60).toFixed(1)} min...`);
  await new Promise((ok, falha) => {
    const p = spawn(process.execPath, [path.join(AQUI, 'transcrever.mjs'), '--pasta', tmp, '--video', 'bloco.wav', '--janela', '20'], { stdio: 'ignore', windowsHide: true });
    p.on('close', (c) => (c === 0 ? ok() : falha(new Error('o reconhecimento do bloco parou (código ' + c + ')'))));
  });
  const novas = JSON.parse(fs.readFileSync(path.join(tmp, 'palavras.json'), 'utf8')).palavras.map((w) => ({ w: w.w, t0: +(w.t0 + ini).toFixed(3), t1: +(w.t1 + ini).toFixed(3) }));
  const arq = path.join(pasta, 'palavras.json');
  let atual = { palavras: [] }; try { atual = JSON.parse(fs.readFileSync(arq, 'utf8')); } catch {}
  const palavras = [...atual.palavras.filter((w) => w.t0 < ini), ...novas];
  fs.writeFileSync(arq + '.tmp', JSON.stringify({ duracao: fimB, texto: palavras.map((w) => w.w).join(' '), palavras }, null, 1));
  fs.renameSync(arq + '.tmp', arq);
  fs.writeFileSync(path.join(pasta, 'trabalho', 'transcricao.json'), JSON.stringify({ chave: 'aovivo', fonte: 'ao-vivo.mp4', palavras: palavras.length, duracao: fimB, em: new Date().toISOString() }, null, 1));
  e.transcritoSeg = fimB; e.palavras = palavras.length; e.erroFala = null;
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ------------------------------------------------------------------ terminal
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : undefined; };
  const pasta = resolverPasta(arg('pasta'));
  try {
    if (process.argv.includes('--juntar')) {
      const d = juntar(pasta);
      try { atualizarChat(pasta); } catch {}
      console.log(`ao-vivo.mp4: ${(d / 60).toFixed(1)} min`); process.exit(0);
    }
    if (process.argv.includes('--parar')) { fs.mkdirSync(path.dirname(arqParar(pasta)), { recursive: true }); fs.writeFileSync(arqParar(pasta), '1'); console.log('Pedido para parar enviado.'); process.exit(0); }
    if (!arg('link')) { console.log('Uso: node motor\\aovivo.mjs --pasta video-X --link URL'); process.exit(2); }
    await acompanhar(pasta, arg('link'));
  } catch (err) { console.log(err.message); process.exit(1); }
}
