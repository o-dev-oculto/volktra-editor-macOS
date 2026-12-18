// =====================================================================================
// VolktraEditor — CORTES VERTICAIS DE UM VÍDEO ANIMADO HORIZONTAL (menu "Gerar cortes de vídeos horizontais animados")
// O vídeo animado (feito do zero pelo animado.mjs) é DESENHADO DE NOVO em pé (1080x1920) só nos trechos escolhidos:
// nada de fundo borrado nem de recorte do vídeo deitado. O som (narração + música + efeitos) vem do vídeo pronto.
//
// Projeto de cortes (pedido.json com tipo "cortes" e "animado": "video-<origem>"):
//   node motor\cortes-animado.mjs --pasta video-X --preparar   liga o vídeo pronto da origem como longo.mp4 (sem copiar) e escreve o
//                                                              palavras.json no tempo do vídeo (com as correções da origem)
//   node motor\cortes-animado.mjs --pasta video-X --cenas      lista as cenas da origem (tempo, placa/título, frase) para escolher trechos
//   node motor\cortes.mjs --pasta video-X                      gera os cortes (cada trecho: animado.mjs --orientacao vertical --trecho)
// edicao.json: o de cortes de sempre + "animado": "video-<origem>" e "video": "longo.mp4" (o cortes.mjs cuida do resto: sem música
// nova, sem recorte; "zoomVertical" (padrão 2,2) = quanto a câmera do mundo de blocos chega mais perto no quadro em pé).
// =====================================================================================
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { exigirFfmpeg, resolverPasta } from './dependencias.mjs';
import { lerMarca } from './marca.mjs';

const MOTOR = path.dirname(fileURLToPath(import.meta.url));
const lerJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };
const duracao = (ff, arq) => { const m = String(spawnSync(ff, ['-hide_banner', '-i', arq], { windowsHide: true }).stderr).match(/Duration: (\d+):(\d+):([\d.]+)/); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0; };

/** a pasta do vídeo animado de origem (do edicao.json ou do pedido.json do projeto de cortes) */
export function origemAnimada(pasta) {
  const id = lerJson(path.join(pasta, 'edicao.json'))?.animado || lerJson(path.join(pasta, 'pedido.json'))?.animado;
  if (!id) return null;
  const src = resolverPasta(id);
  const cfg = lerJson(path.join(src, 'edicao.json'));
  if (!cfg || cfg.tipo !== 'animado') throw new Error(`A origem "${id}" não é um vídeo animado (edicao.json com tipo "animado").`);
  if (!fs.existsSync(path.join(src, cfg.saida || 'video_editado.mp4'))) throw new Error(`O vídeo animado "${id}" ainda não foi gerado (falta o ${cfg.saida || 'video_editado.mp4'}).`);
  return { id: path.basename(src), src, cfg, pronto: path.join(src, cfg.saida || 'video_editado.mp4') };
}

/** abertura da marca no vídeo pronto (o som e a fala do vídeo pronto ficam atrasados por ela) */
export function atrasoMarca(src, ff = exigirFfmpeg()) {
  const fin = lerJson(path.join(src, 'trabalho', 'edicao-final.json')) || {};
  const m = lerMarca(fin.marca);
  return m?.intro ? duracao(ff, m.intro) : 0;
}

/** longo.mp4 (ligação para o vídeo pronto, sem copiar) + palavras.json no tempo do vídeo; refaz se a origem mudou */
export function preparar(pasta, log = console.log) {
  const o = origemAnimada(pasta);
  if (!o) throw new Error('Este projeto não tem "animado" (a pasta do vídeo animado de origem) no pedido.json.');
  const ff = exigirFfmpeg(), st = fs.statSync(o.pronto), marca = path.join(pasta, 'trabalho', 'animado.json');
  fs.mkdirSync(path.join(pasta, 'trabalho'), { recursive: true });
  const chave = `${o.id}|${st.size}|${Math.round(st.mtimeMs)}`, antes = lerJson(marca);
  const longo = path.join(pasta, 'longo.mp4');
  if (antes?.chave === chave && fs.existsSync(longo) && fs.existsSync(path.join(pasta, 'palavras.json'))) { log('A origem não mudou: nada a preparar.'); return antes; }
  // longo.mp4: ligação física (mesmo disco: não ocupa espaço). O animado.mjs troca o arquivo inteiro ao refazer, então a ligação
  // antiga ficaria com o vídeo velho: por isso a "chave" (tamanho + data) refaz a ligação quando a origem muda
  fs.rmSync(longo, { force: true });
  try { fs.linkSync(o.pronto, longo); } catch { fs.copyFileSync(o.pronto, longo); }
  // palavras da narração no tempo do vídeo pronto (narracaoInicio + abertura da marca), já com as correções da origem
  const atraso = atrasoMarca(o.src, ff), ini = (o.cfg.narracao ? (o.cfg.narracaoInicio ?? 0.25) : 0) + atraso;
  const arqPal = path.join(o.src, o.cfg.palavras || 'palavras.json'), P = lerJson(arqPal);
  const cor = o.cfg.correcoes || {}, palavras = [];
  for (const [i, w] of (P?.palavras || []).entries()) {
    let c = cor[i]; if (c === undefined) c = {}; if (typeof c === 'string') c = { w: c };
    const txt = c.w ?? w.w; if (!txt) continue;
    palavras.push({ w: txt, t0: +((c.t0 ?? w.t0) + ini).toFixed(3), t1: +((c.t1 ?? w.t1) + ini).toFixed(3) });
  }
  const dur = duracao(ff, longo);
  fs.writeFileSync(path.join(pasta, 'palavras.json'), JSON.stringify({ duracao: +dur.toFixed(2), corrigido: true, origem: `${o.id} (narração do vídeo animado)`, texto: palavras.map((p) => p.w).join(' '), palavras }, null, 1));
  // para o app não reconhecer a fala de novo (Editar agora): a fala já veio da origem
  fs.writeFileSync(path.join(pasta, 'trabalho', 'transcricao.json'), JSON.stringify({ chave: `longo.mp4|animado|${chave}`, arquivo: 'longo.mp4' }, null, 1));
  const r = { chave, origem: o.id, atraso, duracao: +dur.toFixed(2), palavras: palavras.length };
  fs.writeFileSync(marca, JSON.stringify(r, null, 1));
  log(`Pronto: longo.mp4 (${dur.toFixed(1)} s) e palavras.json (${palavras.length} palavras${palavras.length ? '' : ' — vídeo sem narração'}) de ${o.id}.`);
  return r;
}

/** lista das cenas da origem no tempo do vídeo pronto: ajuda a começar/terminar um corte numa troca de plano */
export function listarCenas(pasta) {
  const o = origemAnimada(pasta), ff = exigirFfmpeg(), atraso = atrasoMarca(o.src, ff);
  const fmt = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
  const cenas = o.cfg.cenas || [];
  const linhas = cenas.map((c, i) => {
    const txt = [c.placa?.txt || c.placa, c.titulo, c.nota && typeof c.nota === 'string' ? `"${c.nota}"` : ''].filter((x) => x && typeof x === 'string').join(' · ');
    return typeof c.t === 'number' ? `${String(i + 1).padStart(3)}  ${fmt(c.t + atraso)}  ${(c.dur ?? 0).toFixed?.(1) ?? ''}s  ${txt}`.trimEnd() : null;
  }).filter(Boolean);
  if (linhas.length) return linhas.join('\n');
  // cenas sem "t" no edicao.json: o próprio animado.mjs calcula os tempos
  const r = spawnSync(process.execPath, [path.join(MOTOR, 'animado.mjs'), '--pasta', o.src, '--tempos'], { encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 26 });
  return (atraso ? `(some ${atraso.toFixed(2)} s da abertura da marca aos tempos abaixo)\n` : '') + (r.stdout || '');
}

/** desenha o trecho [ini, fim] (tempo do vídeo pronto) em pé e junta o som do vídeo pronto → saida (1080x1920, 30 fps) */
export function trechoVertical(pasta, ini, fim, saida, { zoomVertical, log = console.log } = {}) {
  const o = origemAnimada(pasta), ff = exigirFfmpeg();
  const prep = lerJson(path.join(pasta, 'trabalho', 'animado.json')) || preparar(pasta, log);
  const a = Math.max(0, ini - (prep.atraso || 0)), b = Math.max(a + 0.5, fim - (prep.atraso || 0));
  const imagem = saida.replace(/\.mp4$/i, '-imagem.mp4');
  const args = [path.join(MOTOR, 'animado.mjs'), '--pasta', o.src, '--orientacao', 'vertical', '--trecho', `${a.toFixed(3)}-${b.toFixed(3)}`, '--saida', imagem];
  if (zoomVertical) args.push('--zoom-vertical', String(zoomVertical));
  log(`  Desenhando o trecho em pé (${(b - a).toFixed(1)} s de ${o.id})...`);
  const r = spawnSync(process.execPath, args, { stdio: 'inherit', windowsHide: true });
  if (r.status !== 0 || !fs.existsSync(imagem)) throw new Error('não consegui desenhar o trecho em pé');
  const s = spawnSync(ff, ['-hide_banner', '-loglevel', 'error', '-y', '-i', imagem, '-ss', ini.toFixed(3), '-t', (fim - ini).toFixed(3), '-i', path.join(pasta, 'longo.mp4'),
    '-map', '0:v:0', '-map', '1:a:0?', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', saida], { windowsHide: true, encoding: 'utf8' });
  fs.rmSync(imagem, { force: true });
  if (s.status !== 0) throw new Error('não consegui juntar o som: ' + String(s.stderr).slice(0, 300));
}

// ---------- terminal ----------
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
  const PASTA = resolverPasta(arg('pasta', '.'));
  try {
    if (process.argv.includes('--preparar')) preparar(PASTA);
    else if (process.argv.includes('--cenas')) console.log(listarCenas(PASTA));
    else console.log('Use --preparar ou --cenas (veja o topo do motor\\cortes-animado.mjs).');
  } catch (e) { console.log(e.message); process.exit(1); }
}
