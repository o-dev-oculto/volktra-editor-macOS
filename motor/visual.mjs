// =====================================================================================
// VolktraEditor — MOMENTOS DE IMAGEM: acha no vídeo longo (live, gameplay) as mudanças bruscas na TELA
// (morte, vitória, susto, explosão, tela de "game over"), além da fala e do áudio. Só ffmpeg + contas em Node.
//
// Uso (na pasta principal):
//   node motor\visual.mjs --pasta video-NOME            mede o vídeo do edicao.json (ou do pedido) → trabalho\visual.json
//   node motor\visual.mjs --pasta video-NOME --lista    mostra os momentos achados
// O cortes.mjs --texto usa o resultado (marcador 🎬TELA, lista "🎬 Momentos de imagem" e nota dos 🎯 candidatos).
//
// Como mede: o vídeo inteiro em miniatura (64x36, 4 quadros por segundo, ~50x a velocidade normal), SEM a webcam marcada no
// layout (o movimento da pessoa na cam não é evento do jogo). Por segundo: quanto a imagem mudou, brilho e "vermelhidão".
// Tudo é comparado com o RITMO NORMAL da própria live (mediana de ±60 s): jogo de ação mexe sempre; vale o que sai do normal.
//   💥 brusca    a imagem inteira trocou de repente (morte, corte de cena, susto, teleporte)
//   ⚡ clarão    a tela clareou de repente (explosão, flash, vitória)
//   🌑 apagou    a tela escureceu e ficou escura (morte, desmaio, fim de fase)
//   🟥 vermelha  a tela ficou vermelha (dano, morte, "wasted")
//   🌀 agito     alguns segundos com muito mais movimento que o normal (perseguição, tiroteio, luta)
// O momento já é o da tela (sem o atraso do chat). Abrir/fechar MAPA, MENU, CELULAR ou loading também muda a tela inteira:
// cada segundo guarda uma "assinatura" (cores numa grade 8x4) e a troca é descartada quando a tela de antes ou a de depois
// se REPETE várias vezes na live (o mapa e o menu são sempre parecidos; o jogo nunca fica igual). Ainda é uma AJUDA: conferir com folha.mjs --t.
// Saída para máquina: PROGRESSO {json} e FIM {json}. Live que cresce (ao-vivo.mp4) é medida só na parte nova.
// =====================================================================================
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const VERSAO = 2, GW = 64, GH = 36, QPS = 4; // grade e quadros por segundo da medição

export const TIPOS_VISUAL = {
  brusca: '💥 mudança brusca', clarao: '⚡ clarão', apagou: '🌑 tela apagou', vermelha: '🟥 tela vermelha', agito: '🌀 ação intensa',
};

/** máscara da grade: só a área do jogo, sem a webcam (frações 0–1 do layout) */
function mascara(layout) {
  const m = new Uint8Array(GW * GH).fill(1);
  if (!layout || !layout.tipo || layout.tipo === 'normal') return { m, chave: 'tudo' };
  const dentro = (r, x, y) => r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    const fx = (x + 0.5) / GW, fy = (y + 0.5) / GH;
    if ((layout.jogo && !dentro(layout.jogo, fx, fy)) || dentro(layout.cam, fx, fy)) m[y * GW + x] = 0;
  }
  if (m.reduce((a, b) => a + b, 0) < GW * GH * 0.1) m.fill(1); // marcação estranha: mede tudo
  const r = (q) => (q ? [q.x, q.y, q.w, q.h].map((v) => (+v || 0).toFixed(3)).join(',') : '-');
  return { m, chave: `jogo:${r(layout.jogo)}|cam:${r(layout.cam)}` };
}

function duracaoVideo(ffmpeg, arq) {
  const m = String(spawnSync(ffmpeg, ['-hide_banner', '-i', arq], { windowsHide: true }).stderr).match(/Duration: (\d+):(\d+):([\d.]+)/);
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0;
}

/**
 * mede o vídeo (ou devolve do cache). Devolve { d, y, r } por segundo:
 * d = quanto a imagem mudou (maior troca entre quadros no segundo, 0–255), y = brilho médio, r = vermelhidão média.
 */
export async function medirVisual({ ffmpeg, arquivo, cache, layout, aoProgresso }) {
  const st = fs.statSync(arquivo);
  const { m: MASC, chave } = mascara(layout);
  let ant = null; try { ant = JSON.parse(fs.readFileSync(cache, 'utf8')); } catch {}
  const valido = ant && ant.versao === VERSAO && ant.mascara === chave && ant.arquivo === path.basename(arquivo);
  if (valido && ant.tam === st.size && ant.mtime === st.mtimeMs) return ant;
  // a live gravada (ao-vivo.mp4) só cresce: mede da parte nova em diante (com 2 s de folga)
  const cresce = /ao-vivo\.mp4$/i.test(arquivo) && valido && ant.d?.length > 10 && st.size > ant.tam;
  const de = cresce ? ant.d.length - 2 : 0;
  const base = cresce ? { d: ant.d.slice(0, de), y: ant.y.slice(0, de), r: ant.r.slice(0, de), a: ant.a.slice(0, de) } : { d: [], y: [], r: [], a: [] };
  const dur = duracaoVideo(ffmpeg, arquivo);

  const proc = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-skip_frame', 'noref', ...(de ? ['-ss', String(de)] : []), '-i', arquivo,
    '-an', '-sn', '-vf', `fps=${QPS},scale=${GW}:${GH}:flags=area,format=rgb24`, '-f', 'rawvideo', '-'], { windowsHide: true });
  const TAM = GW * GH * 3, N = MASC.reduce((a, b) => a + b, 0);
  let resto = Buffer.alloc(0), quadro = 0, prev = null, seg = { d: 0, y: 0, r: 0, n: 0, a: '' }, ultimoPct = -1;
  const lum = new Float32Array(GW * GH);
  const fechaSeg = () => {
    if (!seg.n) return;
    base.d.push(+seg.d.toFixed(1)); base.y.push(+(seg.y / seg.n).toFixed(1)); base.r.push(+(seg.r / seg.n).toFixed(1)); base.a.push(seg.a);
    seg = { d: 0, y: 0, r: 0, n: 0, a: '' };
  };
  const umQuadro = (buf, o) => {
    let soma = 0, verm = 0, dif = 0;
    for (let i = 0; i < GW * GH; i++) {
      if (!MASC[i]) continue;
      const r = buf[o + i * 3], g = buf[o + i * 3 + 1], b = buf[o + i * 3 + 2];
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      soma += l; verm += Math.max(0, r - (g + b) / 2);
      if (prev) dif += Math.abs(l - prev[i]);
      lum[i] = l;
    }
    seg.d = Math.max(seg.d, prev ? dif / N : 0); seg.y += soma / N; seg.r += verm / N; seg.n++;
    prev = Float32Array.from(lum);
    seg.a = assinatura(buf, o); // a do último quadro do segundo (= a tela "depois" de uma troca)
    quadro++;
    if (quadro % QPS === 0) fechaSeg();
    const pct = dur ? Math.min(100, Math.floor((de + quadro / QPS) / dur * 100)) : 0;
    if (aoProgresso && pct > ultimoPct) { ultimoPct = pct; aoProgresso({ pct, segundos: Math.round(de + quadro / QPS), duracao: Math.round(dur) }); }
  };
  proc.stdout.on('data', (b) => {
    resto = resto.length ? Buffer.concat([resto, b]) : b;
    let o = 0;
    for (; o + TAM <= resto.length; o += TAM) umQuadro(resto, o);
    resto = resto.subarray(o);
  });
  let erro = '';
  proc.stderr.on('data', (b) => { erro += b; if (erro.length > 4000) erro = erro.slice(-4000); });
  const codigo = await new Promise((ok) => { proc.on('close', ok); proc.on('error', () => ok(-1)); });
  fechaSeg();
  if (codigo !== 0 && !base.d.length) throw new Error('Não consegui ler a imagem do vídeo: ' + erro.trim().slice(-300));
  const res = { versao: VERSAO, arquivo: path.basename(arquivo), tam: st.size, mtime: st.mtimeMs, mascara: chave, ...base };
  fs.mkdirSync(path.dirname(cache), { recursive: true });
  fs.writeFileSync(cache, JSON.stringify(res));
  return res;
}

/** assinatura da tela: cor média de cada célula de uma grade 8x4 (96 bytes em base64) */
function assinatura(buf, o) {
  const out = Buffer.alloc(96), cw = GW / 8, ch = GH / 4;
  for (let gy = 0; gy < 4; gy++) for (let gx = 0; gx < 8; gx++) for (let c = 0; c < 3; c++) {
    let s = 0;
    for (let y = gy * ch; y < (gy + 1) * ch; y++) for (let x = gx * cw; x < (gx + 1) * cw; x++) s += buf[o + (y * GW + x) * 3 + c];
    out[(gy * 8 + gx) * 3 + c] = Math.round(s / (cw * ch));
  }
  return out.toString('base64');
}
const distancia = (a, b) => { let s = 0; for (let i = 0; i < 96; i++) s += Math.abs(a[i] - b[i]); return s / 96; };

/** mediana móvel (janela de ±meia segundos) */
function medianaMovel(v, meia = 60) {
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) {
    const j = v.slice(Math.max(0, i - meia), i + meia + 1).sort((a, b) => a - b);
    out[i] = j[j.length >> 1];
  }
  return out;
}

/**
 * momentos de imagem, do mais forte para o mais fraco (separados por pelo menos `separar` s).
 * Cada um: { t (segundo do vídeo), tipo, nota (0–13: 0–10 da imagem + 3 se a voz reagiu), reacao (true/false) }
 * rms (opcional) = volume por segundo em dB (trabalhoenergia.json do cortes.mjs): grito/risada logo depois da troca de tela
 * = o streamer REAGIU ao que aconteceu (abrir mapa/menu quase nunca tem reação).
 */
export function momentosVisuais(v, { rms = null, quantos = 15, separar = 15, PARECIDA = 14, REPETE = 3 } = {}) {
  if (!v?.d?.length) return [];
  const { d, y, r } = v, n = d.length;
  const medD = medianaMovel(d), medR = medianaMovel(r);
  const max = (a, i0, i1) => { let m = -Infinity; for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) m = Math.max(m, a[i]); return m; };
  // tela parada (menu, mapa, loading, celular): quase nada muda por 3 s
  const parado = (i0, i1) => max(d, i0, i1) <= 2.5;
  const todos = [];
  for (let s = 1; s < n; s++) {
    const baseD = Math.max(2, medD[s]);
    const lados = parado(s - 3, s - 1) || parado(s + 1, s + 3);
    // troca brusca da imagem inteira (com um lado parado = entrou/saiu de menu: não conta)
    if (d[s] >= 12 && d[s] / baseD >= 3 && !lados) todos.push({ t: s, tipo: 'brusca', nota: 2 * Math.log2(d[s] / baseD) - 2 });
    // clarão: brilho sobe muito de um segundo para o outro
    const dy = y[s] - y[s - 1];
    if (dy >= 30 && !lados) todos.push({ t: s, tipo: 'clarao', nota: dy / 6 });
    // apagou: brilho cai muito e continua baixo (a tela escura pode ficar parada: morte, desmaio)
    if (-dy >= 30 && (y[s + 1] ?? y[s]) <= y[s - 1] - 25) todos.push({ t: s, tipo: 'apagou', nota: -dy / 6 });
    // vermelha: vermelhidão bem acima do normal (só a entrada)
    const er = r[s] - medR[s];
    if (er >= 18 && r[s - 1] - medR[s - 1] < 18) todos.push({ t: s, tipo: 'vermelha', nota: er / 4 });
    // agito: 5 s seguidos com movimento bem acima do normal (marca o começo)
    if (s >= 2 && s + 2 < n) {
      const media = (d[s - 2] + d[s - 1] + d[s] + d[s + 1] + d[s + 2]) / 5;
      const mediaAnt = s >= 3 ? (d[s - 3] + d[s - 2] + d[s - 1] + d[s] + d[s + 1]) / 5 : 0;
      if (media >= 8 && media / baseD >= 2.2 && !(mediaAnt >= 8 && mediaAnt / Math.max(2, medD[s - 1]) >= 2.2)) todos.push({ t: s - 2, tipo: 'agito', nota: 2 * media / baseD });
    }
  }
  // reação da voz: nos 5 s depois da troca vem um pico NOVO (3 dB acima de tudo dos 10 s antes) entre os 10% mais altos da live
  let p90 = 0;
  if (rms?.length) { const o = rms.filter((x) => x > -70).sort((a, b) => a - b); p90 = o.length ? o[Math.floor(o.length * 0.9)] : 0; }
  const reagiu = (t) => {
    if (!rms?.length || t + 1 >= rms.length) return false;
    let antes = -90; for (let i = Math.max(0, t - 10); i < t; i++) antes = Math.max(antes, rms[i]);
    let depois = -90; for (let i = t; i <= t + 5 && i < rms.length; i++) depois = Math.max(depois, rms[i]);
    return depois >= p90 && depois >= antes + 3;
  };
  // telas que se repetem na live (mapa, menu, loading): quantas vezes a tela do segundo s volta (a 20 s ou mais dela)
  const sigs = (v.a || []).map((x) => (x ? Buffer.from(x, 'base64') : null));
  const cacheVezes = new Map();
  const vezes = (s) => {
    s = Math.max(0, Math.min(n - 1, s));
    if (!sigs[s]) return 0;
    if (cacheVezes.has(s)) return cacheVezes.get(s);
    let q = 0, ult = -1e9;
    for (let k = 0; k < sigs.length && q < 9; k++) {
      if (Math.abs(k - s) < 20 || k - ult < 20 || !sigs[k]) continue;
      if (distancia(sigs[s], sigs[k]) < PARECIDA) { q++; ult = k; }
    }
    cacheVezes.set(s, q); return q;
  };
  const telaRepetida = (e) => vezes(e.t - 1) >= REPETE || vezes(e.t + 1) >= REPETE || (e.tipo === 'agito' && vezes(e.t + 2) >= REPETE);
  for (const e of todos) { e.nota = Math.min(10, Math.max(0, e.nota)); e.reacao = reagiu(e.t); if (e.reacao) e.nota += 3; }
  const lista = [];
  for (const e of todos.sort((a, b) => b.nota - a.nota)) {
    if (lista.length >= quantos) break;
    if (!lista.every((x) => Math.abs(x.t - e.t) >= separar)) continue;
    if (telaRepetida(e)) continue;
    lista.push({ ...e, nota: +e.nota.toFixed(1) });
  }
  return lista;
}

// ------------------------------------------------------------------ terminal
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { exigirFfmpeg, resolverPasta } = await import('./dependencias.mjs');
  const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
  const PASTA = resolverPasta(arg('pasta', '.'));
  const ler = (f) => { try { return JSON.parse(fs.readFileSync(path.join(PASTA, f), 'utf8').replace(/^﻿/, '')); } catch { return {}; } };
  const CFG = ler('edicao.json'), PED = ler('pedido.json');
  const videos = Array.isArray(PED.videos) ? PED.videos : [];
  const video = arg('de') || CFG.video || (PED.aovivo ? 'ao-vivo.mp4' : videos.length > 1 ? 'juntado.mp4' : videos[0]);
  if (!video || !fs.existsSync(path.join(PASTA, video))) { console.log('Não achei o vídeo (use --de arquivo.mp4).'); process.exit(1); }
  const inicio = Date.now();
  let ultimo = -1;
  const v = await medirVisual({
    ffmpeg: exigirFfmpeg(), arquivo: path.join(PASTA, video), cache: path.join(PASTA, 'trabalho', 'visual.json'), layout: CFG.layout || PED.layout,
    aoProgresso: (p) => { if (p.pct === ultimo) return; ultimo = p.pct; const gasto = (Date.now() - inicio) / 1000; console.log('PROGRESSO ' + JSON.stringify({ ...p, restante: p.pct > 2 ? Math.round(gasto / p.pct * (100 - p.pct)) : null })); },
  });
  let rms = null; try { rms = JSON.parse(fs.readFileSync(path.join(PASTA, 'trabalho', 'energia.json'), 'utf8')).rms; } catch {}
  const momentos = momentosVisuais(v, { rms, quantos: Math.max(15, Math.round(v.d.length / 60 / 3)) });
  if (process.argv.includes('--lista')) {
    const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    for (const m of [...momentos].sort((a, b) => a.t - b.t)) console.log(`${mmss(m.t)}  ${TIPOS_VISUAL[m.tipo]}  nota ${m.nota}${m.reacao ? '  🗣 reação' : ''}`);
  }
  console.log('FIM ' + JSON.stringify({ segundos: v.d.length, momentos: momentos.length, tempo: Math.round((Date.now() - inicio) / 1000) }));
}
