// =====================================================================================
// VolktraEditor — ENXUGAR vídeo falado: corta pausas, vícios ("éé", "hum") e palavras repetidas ("eu eu")
// e (opcional) faz o jump cut com zoom alternado a cada corte.
//
// Uso (depois do transcrever.mjs e das "correcoes" no edicao.json):
//   node motor\enxugar.mjs --pasta video-NOME [--forcar]
// Lê do edicao.json:
//   video       o vídeo original
//   correcoes   aplicadas antes de decidir o que cortar (índices do palavras.json)
//   enxugar     { pausa: 0.30   maior silêncio que fica entre duas falas (s)
//                 antes: 0.10, depois: 0.20   folga antes/depois de cada trecho falado (s)
//                 vicios: true      corta "é", "éé", "hum", "ahn"...
//                 repeticoes: true  corta a 1ª vez de palavra/par repetido ("eu eu", "a gente a gente")
//                 zoom: true        zoom alternado (1,0 ↔ 1,12) a cada corte (jump cut)
//                 manter: [12, 13]  índices do palavras.json que NÃO podem ser cortados }
//   remover     [[a, b], ...]  trechos cortados à mão no editor da tela (segundos do vídeo ORIGINAL). Valem com ou sem
//               "enxugar": sem ele, só esses trechos saem (sem cortar pausas nem vícios e sem zoom alternado).
// Gera:
//   trabalho\enxuto.mp4        vídeo sem as pausas (o editar.mjs usa sozinho quando há "enxugar" no edicao.json)
//   palavras_enxuto.json       palavras com os tempos do vídeo enxuto (já corrigidas)
//   trabalho\enxugar.json      relatório: duração antes/depois, trechos e palavras cortadas
//   trabalho\enxuto-narracao.wav   (só com "narracao") a narração cortada nos MESMOS trechos do vídeo. Ela e o palavras_enxuto.json
//                              ficam no tempo do vídeo enxuto, já com o narracaoInicio dentro ("tempo": "video").
// O áudio é cortado nas amostras com fade de 8 ms (sem estalo); os cortes caem em quadros exatos (30 fps).
// =====================================================================================
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { exigirFfmpeg, resolverPasta, tamanhoVisto } from './dependencias.mjs';
import { codecsVideo, CANAIS_NAVEGADOR, ARGS_GPU_NAVEGADOR } from './plataforma.mjs';

const FFMPEG = exigirFfmpeg();
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const PASTA = resolverPasta(arg('pasta', '.'));
const CFG = JSON.parse(fs.readFileSync(path.join(PASTA, 'edicao.json'), 'utf8').replace(/^﻿/, ''));
const TRAB = path.join(PASTA, 'trabalho');
fs.mkdirSync(TRAB, { recursive: true });
// só trechos cortados à mão (editor da tela), sem "enxugar": mantém o vídeo inteiro menos esses trechos
const SO_REMOVER = !(CFG.enxugar && CFG.enxugar.ativo !== false);
const OP = { pausa: 0.30, antes: 0.10, depois: 0.20, vicios: true, repeticoes: true, zoom: true, manter: [], ...(CFG.enxugar || {}), ...(SO_REMOVER ? { vicios: false, repeticoes: false, zoom: false } : {}) };
const REMOVER = (Array.isArray(CFG.remover) ? CFG.remover : []).map(([a, b]) => [+a, +b]).filter(([a, b]) => Number.isFinite(a) && b - a > 0.05).sort((x, y) => x[0] - y[0]);
const removido = (t) => REMOVER.some(([a, b]) => t > a && t < b);
const FPS = 30, SR = 48000;
const ORIGEM = path.join(PASTA, CFG.video);
if (!fs.existsSync(ORIGEM)) { console.log('Não achei o vídeo', CFG.video); process.exit(1); }
// vídeo + narração: a fala (palavras.json) está no tempo da narração, que entra NARR_INI segundos depois do vídeo
const NARR = CFG.narracao ? path.join(PASTA, CFG.narracao) : null, NARR_INI = NARR ? (CFG.narracaoInicio ?? 0.25) : 0;
if (NARR && !fs.existsSync(NARR)) { console.log('Não achei a narração', CFG.narracao); process.exit(1); }

// ------------------------------------------------------------------ informações do vídeo
const info = String(spawnSync(FFMPEG, ['-hide_banner', '-i', ORIGEM]).stderr);
const md = info.match(/Duration: (\d+):(\d+):([\d.]+)/);
const DUR = +md[1] * 3600 + +md[2] * 60 + +md[3];
const TEM_AUDIO = /Stream #.*Audio:/.test(info);

// ------------------------------------------------------------------ palavras (com as correções)
const arqPal = path.join(PASTA, 'palavras.json');
if (!fs.existsSync(arqPal)) { console.log('Falta o palavras.json: rode antes  node motor\\transcrever.mjs --pasta ' + path.basename(PASTA)); process.exit(1); }
const brutas = JSON.parse(fs.readFileSync(arqPal, 'utf8')).palavras;
const COR = CFG.correcoes || {};
const pal = brutas.map((p, i) => {
  let c = COR[i]; if (c === undefined) c = {}; if (typeof c === 'string') c = { w: c };
  return { i, w: c.w ?? p.w, t0: (c.t0 ?? p.t0) + NARR_INI, t1: (c.t1 ?? p.t1) + NARR_INI };
}).filter((p) => p.w && !/^\[.*\]$|^♪+$/.test(p.w.trim())); // "[Música]" e "♪" não são fala
for (const p of pal) { if (p.t1 - p.t0 > 0.9) p.t0 = p.t1 - 0.6; if (p.t1 <= p.t0) p.t1 = p.t0 + 0.08; }

const norm = (w) => w.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const VICIO = /^(e+h*|eh+|a+h*|ah+n*|a+n+|hum+|hm+|uhum|uh+|er+|ehn|ahm|aham)$/;
const manter = new Set((OP.manter || []).map(Number));
const fora = new Map(); // índice → motivo
for (let k = 0; k < pal.length; k++) {
  const p = pal[k], n = norm(p.w);
  if (manter.has(p.i)) continue;
  // vício: palavra sozinha que é só "é/éé/hum/ahn". "é" curtinho no meio da frase costuma ser o verbo: só corta se estiver isolado
  if (OP.vicios && VICIO.test(n)) {
    const ant = pal[k - 1], prox = pal[k + 1];
    const isolado = (!ant || p.t0 - ant.t1 > 0.15) || (!prox || prox.t0 - p.t1 > 0.15) || p.t1 - p.t0 > 0.35 || n.length > 1;
    if (isolado && !(n === 'e' && p.t1 - p.t0 < 0.2)) { fora.set(k, 'vício'); continue; }
  }
  if (OP.repeticoes) {
    const a = pal[k + 1], b = pal[k + 2], c = pal[k + 3];
    if (a && n && n === norm(a.w) && a.t0 - p.t1 < 0.6 && n.length > 1 && !manter.has(a.i)) { fora.set(k, 'repetida'); continue; }
    if (a && b && c && n && norm(a.w) && n === norm(b.w) && norm(a.w) === norm(c.w) && b.t0 - a.t1 < 0.6 && !manter.has(a.i)) { fora.set(k, 'repetida'); fora.set(k + 1, 'repetida'); k++; continue; }
  }
}

// ------------------------------------------------------------------ trechos que ficam
const trechos = [];
let atual = null, limite = 0; // limite = nenhum trecho começa antes disso (fim da última palavra cortada)
for (let k = 0; k < pal.length; k++) {
  const p = pal[k];
  if (fora.has(k)) { // palavra cortada: fecha o trecho antes dela, sem engolir a palavra (nem com a folga)
    if (atual) { trechos.push(atual); atual = null; }
    if (trechos.length) trechos.at(-1).b = Math.min(trechos.at(-1).b, p.t0);
    limite = Math.max(limite, p.t1);
    continue;
  }
  if (atual && p.t0 - atual.ultimo <= OP.pausa) { atual.b = p.t1 + OP.depois; atual.ultimo = p.t1; atual.palavras.push(k); }
  else {
    if (atual) trechos.push(atual);
    atual = { a: Math.max(p.t0 - OP.antes, limite), b: p.t1 + OP.depois, ultimo: p.t1, palavras: [k] };
  }
}
if (atual) trechos.push(atual);
// encaixa nos quadros (30 fps), tira sobreposição e junta o que encostou
const q = (x) => Math.round(x * FPS) / FPS;
let segs = trechos.filter((t) => t.palavras?.length).map((t) => ({ a: Math.max(0, q(t.a)), b: Math.min(Math.floor(DUR * FPS - 1) / FPS, q(t.b)), palavras: t.palavras }));
segs.sort((x, y) => x.a - y.a);
const juntos = [];
for (const s of segs) {
  if (s.b - s.a < 2 / FPS) continue;
  const u = juntos.at(-1);
  if (u && s.a <= u.b + 1 / FPS) { u.b = Math.max(u.b, s.b); u.palavras.push(...s.palavras); }
  else juntos.push({ ...s, palavras: [...s.palavras] });
}
segs = juntos;
// sem "enxugar": o vídeo inteiro é um trecho só (os cortes à mão saem logo abaixo)
if (SO_REMOVER) segs = [{ a: 0, b: Math.floor(DUR * FPS - 1) / FPS, palavras: pal.map((_, k) => k) }];
// cortes à mão (editor da tela): tira esses pedaços dos trechos que ficaram
for (const [ra, rb] of REMOVER) {
  segs = segs.flatMap((sg) => (rb <= sg.a || ra >= sg.b) ? [sg] : [
    ...(ra > sg.a ? [{ ...sg, b: q(ra) }] : []),
    ...(rb < sg.b ? [{ ...sg, a: q(rb) }] : []),
  ]).filter((sg) => sg.b - sg.a >= 2 / FPS);
}
if (!segs.length) { console.log('Não sobrou nenhum trecho falado (o palavras.json está vazio?).'); process.exit(1); }
let acc = 0;
for (const s of segs) { s.novo = acc; acc += s.b - s.a; }
const DUR_NOVA = acc;

// ------------------------------------------------------------------ palavras no tempo novo
const mapa = (t) => {
  const s = segs.find((x) => t >= x.a - 0.05 && t <= x.b + 0.05) || segs.reduce((m, x) => (Math.abs(x.a - t) < Math.abs(m.a - t) ? x : m));
  return +(s.novo + Math.min(s.b - s.a, Math.max(0, t - s.a))).toFixed(3);
};
const novas = [];
pal.forEach((p, k) => { if (!fora.has(k) && !removido((p.t0 + p.t1) / 2)) novas.push({ i: p.i, w: p.w, t0: mapa(p.t0), t1: Math.max(mapa(p.t0) + 0.06, mapa(p.t1)) }); });
fs.writeFileSync(path.join(PASTA, 'palavras_enxuto.json'), JSON.stringify({ duracao: DUR_NOVA, corrigido: true, ...(NARR ? { tempo: 'video' } : {}), texto: novas.map((p) => p.w).join(' '), palavras: novas }, null, 1));

const cortadas = [...fora].map(([k, motivo]) => ({ indice: pal[k].i, w: pal[k].w, t: pal[k].t0, motivo }));
const relatorio = {
  antes: +DUR.toFixed(2), depois: +DUR_NOVA.toFixed(2), economia: +(DUR - DUR_NOVA).toFixed(2), cortes: segs.length - 1,
  trechos: segs.map((s) => ({ de: +s.a.toFixed(3), ate: +s.b.toFixed(3), novo: +s.novo.toFixed(3) })), cortadas,
};
const [VISTO_W, VISTO_H] = tamanhoVisto(info) || [1080, 1920]; // celular em pé: o tamanho já girado (é assim que o ffmpeg entrega os quadros)
const girado = !new RegExp(`Video:.*?, ${VISTO_W}x${VISTO_H}`).test(info);
// (só o que mudou de jeito entra na assinatura: os vídeos enxutos já prontos dos outros projetos continuam valendo)
const assinatura = crypto.createHash('sha1').update(JSON.stringify([CFG.video, fs.statSync(ORIGEM).size, relatorio.trechos, OP.zoom, 'v2',
  ...(girado ? ['girado'] : []), ...(NARR ? [CFG.narracao, fs.statSync(NARR).size, NARR_INI] : [])])).digest('hex');
const ARQ_REL = path.join(TRAB, 'enxugar.json'), SAIDA = path.join(TRAB, 'enxuto.mp4'), SAIDA_NARR = path.join(TRAB, 'enxuto-narracao.wav');
const resumo = () => {
  console.log(`Enxugado: ${DUR.toFixed(1)} s → ${DUR_NOVA.toFixed(1)} s (−${(DUR - DUR_NOVA).toFixed(1)} s, ${segs.length - 1} cortes).`);
  if (cortadas.length) console.log('Palavras cortadas (índice do palavras.json): ' + cortadas.map((c) => `#${c.indice} "${c.w}" ${c.t.toFixed(1)}s (${c.motivo})`).join(' · '));
  console.log('Tempos novos em palavras_enxuto.json (use esses tempos nos carimbos).');
};
try {
  const velho = JSON.parse(fs.readFileSync(ARQ_REL, 'utf8'));
  if (velho.assinatura === assinatura && fs.existsSync(SAIDA) && (!NARR || fs.existsSync(SAIDA_NARR)) && !process.argv.includes('--forcar')) { resumo(); console.log('(vídeo enxuto já estava pronto)'); process.exit(0); }
} catch {}

// ------------------------------------------------------------------ áudio: corta nas amostras com fade de 8 ms
/** corta o áudio de um arquivo nos trechos que ficaram. atraso = segundo do VÍDEO em que esse áudio começa (a narração) */
function cortarAudio(origem, destino, atraso = 0) {
  const bruto = path.join(TRAB, 'enxugar-audio.raw');
  const r = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', origem, '-vn', '-ac', '2', '-ar', String(SR), '-f', 's16le', bruto]);
  if (r.status !== 0) { console.log(String(r.stderr)); process.exit(1); }
  const fd = fs.openSync(bruto, 'r'), tamBruto = fs.fstatSync(fd).size;
  const totalAmostras = segs.reduce((s, x) => s + Math.round((x.b - x.a) * SR), 0);
  const out = fs.openSync(destino, 'w');
  const cab = Buffer.alloc(44);
  cab.write('RIFF', 0); cab.writeUInt32LE(36 + totalAmostras * 4, 4); cab.write('WAVEfmt ', 8); cab.writeUInt32LE(16, 16); cab.writeUInt16LE(1, 20); cab.writeUInt16LE(2, 22);
  cab.writeUInt32LE(SR, 24); cab.writeUInt32LE(SR * 4, 28); cab.writeUInt16LE(4, 32); cab.writeUInt16LE(16, 34); cab.write('data', 36); cab.writeUInt32LE(totalAmostras * 4, 40);
  fs.writeSync(out, cab);
  const FADE = Math.round(0.008 * SR);
  for (const s of segs) {
    const n = Math.round((s.b - s.a) * SR), de = Math.round((s.a - atraso) * SR) * 4;
    const buf = Buffer.alloc(n * 4), ini = Math.max(0, de), pula = ini - de; // antes de a narração começar = silêncio
    const cabe = Math.min(buf.length - pula, tamBruto - ini);
    if (cabe > 0) fs.readSync(fd, buf, pula, cabe, ini);
    for (let i = 0; i < Math.min(FADE, n); i++) {
      const g = i / FADE;
      for (const off of [i * 4, i * 4 + 2]) buf.writeInt16LE(Math.round(buf.readInt16LE(off) * g), off);
      for (const off of [(n - 1 - i) * 4, (n - 1 - i) * 4 + 2]) buf.writeInt16LE(Math.round(buf.readInt16LE(off) * g), off);
    }
    fs.writeSync(out, buf);
  }
  fs.closeSync(fd); fs.closeSync(out); fs.rmSync(bruto, { force: true });
  return destino;
}
const wavNovo = TEM_AUDIO ? cortarAudio(ORIGEM, path.join(TRAB, 'enxugar-audio.wav')) : null;
const narrNova = NARR ? cortarAudio(NARR, path.join(TRAB, 'enxuto-narracao-parcial.wav'), NARR_INI) : null;

// ------------------------------------------------------------------ vídeo: escolhe os quadros dos trechos (+ zoom alternado)
const VW = VISTO_W & ~1, VH = VISTO_H & ~1;
const sel = segs.map((s) => `gte(t,${(s.a - 0.0005).toFixed(4)})*lt(t,${(s.b - 0.0005).toFixed(4)})`).join('+');
let filtro = `[0:v]fps=${FPS},select='${sel}',setpts=N/${FPS}/TB`;
if (OP.zoom && segs.length > 1) {
  const z = segs.map((s, k) => (k % 2 ? `between(t,${s.novo.toFixed(4)},${(s.novo + s.b - s.a - 0.001).toFixed(4)})` : null)).filter(Boolean);
  const Z = `(1+0.12*(${z.join('+') || '0'}))`;
  filtro += `,scale=w='trunc(${VW}*${Z}/2)*2':h='trunc(${VH}*${Z}/2)*2':eval=frame:flags=bicubic,crop=${VW}:${VH}`;
}
filtro += `,setsar=1[v]`;
fs.writeFileSync(path.join(TRAB, 'enxugar-filtro.txt'), filtro);
const codecs = codecsVideo([['h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', '17', '-b:v', '0'], ['h264_qsv', '-global_quality', '18'], ['h264_amf', '-quality', 'quality'], ['libx264', '-preset', 'veryfast', '-crf', '16']]); // Mac: VideoToolbox → x264 (motor\plataforma.mjs)
const PARCIAL = path.join(TRAB, 'enxuto-parcial.mp4');
console.log(`Enxugando ${segs.length} trechos...`);
let ok = false;
for (const [cod, ...op] of codecs) {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', ORIGEM, ...(wavNovo ? ['-i', wavNovo] : []), '-filter_complex_script', path.join(TRAB, 'enxugar-filtro.txt'),
    '-map', '[v]', ...(wavNovo ? ['-map', '1:a', '-c:a', 'aac', '-b:a', '256k'] : []), '-c:v', cod, ...op, '-pix_fmt', 'yuv420p', '-r', String(FPS), '-shortest', '-movflags', '+faststart', PARCIAL], { stdio: ['ignore', 'inherit', 'inherit'] });
  if (r.status === 0) { ok = true; break; }
}
if (!ok) { console.log('Não consegui gravar o vídeo enxuto.'); process.exit(1); }
// o enxuto.mp4 pode estar aberto (prévia do editor da tela tocando ele): tenta de novo por uns segundos
for (let tentativa = 0; ; tentativa++) {
  try { fs.renameSync(PARCIAL, SAIDA); break; }
  catch (e) {
    if (tentativa >= 20) { console.log('O vídeo enxuto está aberto em outro programa (feche a prévia/o vídeo e rode de novo).'); process.exit(1); }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  }
}
if (wavNovo) fs.rmSync(wavNovo, { force: true });
if (narrNova) fs.renameSync(narrNova, SAIDA_NARR); else fs.rmSync(SAIDA_NARR, { force: true });
fs.writeFileSync(ARQ_REL, JSON.stringify({ ...relatorio, assinatura }, null, 1));
resumo();
console.log('Pronto:', SAIDA);
