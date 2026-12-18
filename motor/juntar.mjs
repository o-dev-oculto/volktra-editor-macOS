// =====================================================================================
// VolktraEditor — JUNTAR VÁRIOS VÍDEOS EM UM (serve para todos os vídeos)
// Quando o pedido tem mais de um vídeo: junta na ordem da lista "videos" do pedido.json.
// Todos ficam do tamanho do primeiro (os de outra proporção entram inteiros, com barras pretas),
// 30 fps, áudio 48 kHz estéreo (vídeo sem som ganha silêncio). Qualidade alta: o editar.mjs grava de novo depois.
//
// Uso (na pasta principal do VolktraEditor):
//   node motor\juntar.mjs --pasta video-NOME                         usa a lista "videos" do pedido.json
//   node motor\juntar.mjs --pasta video-NOME --videos a.mp4,b.mp4    lista na mão (arquivos da pasta do vídeo)
//   --saida juntado.mp4   (padrão)  → depois use "video": "juntado.mp4" no edicao.json
// =====================================================================================
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { RAIZ, exigirFfmpeg, resolverPasta } from './dependencias.mjs';
import { codecsVideo, CANAIS_NAVEGADOR, ARGS_GPU_NAVEGADOR } from './plataforma.mjs';

const FFMPEG = exigirFfmpeg();
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const PASTA = resolverPasta(arg('pasta', '.'));
const SAIDA = arg('saida', 'juntado.mp4');
const pedido = (() => { try { return JSON.parse(fs.readFileSync(path.join(PASTA, 'pedido.json'), 'utf8').replace(/^﻿/, '')); } catch { return {}; } })();
const lista = arg('videos') ? arg('videos').split(',').map((s) => s.trim()).filter(Boolean)
  : (pedido.videos || []).map((v) => (typeof v === 'string' ? v : v.arquivo || v.nome)).filter(Boolean);
if (lista.length < 2) { console.log('Preciso de 2 ou mais vídeos (lista "videos" do pedido.json ou --videos a.mp4,b.mp4).'); process.exit(1); }

function sondar(arq) {
  const info = String(spawnSync(FFMPEG, ['-hide_banner', '-i', arq]).stderr);
  const md = info.match(/Duration: (\d+):(\d+):([\d.]+)/);
  const rs = info.match(/Video:.*?, (\d{2,5})x(\d{2,5})/);
  let w = rs ? +rs[1] : 0, h = rs ? +rs[2] : 0;
  if (/rotate\s*:\s*(90|270|-90)/.test(info) || /rotation of -?90/.test(info)) [w, h] = [h, w];
  return { dur: md ? +md[1] * 3600 + +md[2] * 60 + +md[3] : 0, audio: /Stream #.*Audio:/.test(info), w, h };
}
const arqs = lista.map((v) => path.resolve(PASTA, v));
for (const a of arqs) if (!fs.existsSync(a)) { console.log('Não achei', a); process.exit(1); }
const infos = arqs.map(sondar);
const par = (x) => Math.max(2, Math.round(x / 2) * 2);
const W = par(infos[0].w), H = par(infos[0].h);
infos.forEach((x, i) => console.log(`${i + 1}. ${lista[i]}  ${x.w}x${x.h}  ${x.dur.toFixed(1)} s${x.audio ? '' : '  (sem som)'}`));

const f = [];
infos.forEach((x, i) => {
  f.push(`[${i}:v]fps=30,scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1[v${i}]`);
  f.push(x.audio ? `[${i}:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=0:${x.dur.toFixed(3)}[a${i}]`
    : `anullsrc=r=48000:cl=stereo,atrim=0:${x.dur.toFixed(3)}[a${i}]`);
});
f.push(`${infos.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${infos.length}:v=1:a=1[v][a]`);
const TRAB = path.join(PASTA, 'trabalho'); fs.mkdirSync(TRAB, { recursive: true });
fs.writeFileSync(path.join(TRAB, 'filtro-juntar.txt'), f.join(';'));

const entradas = arqs.flatMap((a) => ['-i', a]);
const codecs = codecsVideo([['h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', '16', '-b:v', '0'], ['h264_qsv', '-global_quality', '17'], ['h264_amf', '-quality', 'quality'], ['libx264', '-preset', 'veryfast', '-crf', '16']]); // Mac: VideoToolbox → x264 (motor\plataforma.mjs)
for (const [cod, ...op] of codecs) {
  console.log('Juntando com', cod, '...');
  const r = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...entradas, '-filter_complex_script', path.join(TRAB, 'filtro-juntar.txt'),
    '-map', '[v]', '-map', '[a]', '-c:v', cod, ...op, '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', path.join(PASTA, SAIDA)], { stdio: ['ignore', 'inherit', 'inherit'] });
  if (r.status === 0) { console.log('Pronto:', path.join(PASTA, SAIDA), `(${W}x${H}, ${infos.reduce((s, x) => s + x.dur, 0).toFixed(1)} s) → use "video": "${SAIDA}" no edicao.json`); process.exit(0); }
}
console.log('Não consegui juntar os vídeos.'); process.exit(1);
