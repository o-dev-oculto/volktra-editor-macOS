// =====================================================================================
// VolktraEditor — folhas de teste (para conferir vídeos e achar coordenadas)
// Uso (na pasta principal do VolktraEditor):
//   node motor\folha.mjs --pasta video-NOME                 tela.mp4 a cada 2 s, com grade e coordenadas
//   node motor\folha.mjs --pasta video-NOME --cada 1        a cada 1 s
//   node motor\folha.mjs --pasta video-NOME --t 12.5        um quadro só, tamanho cheio, grade fina
//   node motor\folha.mjs --pasta video-NOME --de final      o vídeo pronto (video_editado.mp4)
//   node motor\folha.mjs --pasta video-NOME --de original.mp4 --quadros 8   8 quadros espalhados pelo vídeo (rápido em live longa)
// Vídeo com mais de 10 min (ou --cada 5 ou mais): pula direto para cada horário em vez de ler o vídeo inteiro.
// Saída: video-NOME\trabalho\folha-*.jpg   (cada folha tem até 12 quadros, com o tempo em cima)
// =====================================================================================
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { exigirFfmpeg, resolverPasta, tamanhoVisto } from './dependencias.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FFMPEG = exigirFfmpeg();
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const PASTA = resolverPasta(arg('pasta', '.'));
const TRAB = path.join(PASTA, 'trabalho');
fs.mkdirSync(TRAB, { recursive: true });
const DE = arg('de', 'tela');
// nome do arquivo da folha: "final"/"tela" ou o nome do vídeo (--de cortes/01-x.mp4 → folha-01-x-01.jpg)
const NOME_DE = ['final', 'tela'].includes(DE) ? DE : path.basename(DE, path.extname(DE)).replace(/[^A-Za-z0-9_-]+/g, '_');
const cfg = (() => { try { return JSON.parse(fs.readFileSync(path.join(PASTA, 'edicao.json'), 'utf8')); } catch { return {}; } })();
const ARQ = DE === 'final' ? path.join(PASTA, cfg.saida || 'video_editado.mp4') : DE === 'tela' ? path.join(TRAB, 'tela.mp4') : path.resolve(PASTA, DE);
if (!fs.existsSync(ARQ)) { console.log('Não achei', ARQ, DE === 'tela' ? '(rode antes: node motor\\tutorial.mjs --pasta ... --ate tela)' : ''); process.exit(1); }

const info = String(spawnSync(FFMPEG, ['-hide_banner', '-i', ARQ]).stderr);
const md = info.match(/Duration: (\d+):(\d+):([\d.]+)/);
const DUR = +md[1] * 3600 + +md[2] * 60 + +md[3];
const [VW, VH] = tamanhoVisto(info); // vídeo de celular em pé: o tamanho já girado
const FONTE = `'${path.join(RAIZ, 'fontes', 'ariblk.ttf').replace(/\\/g, '/').replace(/:/g, '\\:')}'`;

// grade com os números em pixels do vídeo original
function grade(esc, passo, tamFonte) {
  const f = [`drawgrid=w=${passo * esc}:h=${passo * esc}:t=1:color=0x22F23C@0.55`];
  for (let x = passo; x < VW; x += passo) f.push(`drawtext=fontfile=${FONTE}:text='${x}':x=${x * esc + 3}:y=3:fontsize=${tamFonte}:fontcolor=0x22F23C:borderw=2:bordercolor=black`);
  for (let y = passo; y < VH; y += passo) f.push(`drawtext=fontfile=${FONTE}:text='${y}':x=3:y=${y * esc + 3}:fontsize=${tamFonte}:fontcolor=0x22F23C:borderw=2:bordercolor=black`);
  return f.join(',');
}
const tempo = (tam) => `drawtext=fontfile=${FONTE}:text='%{pts\\:hms}':x=(w-tw)/2:y=h-th-8:fontsize=${tam}:fontcolor=white:box=1:boxcolor=black@0.7:boxborderw=6`;

let filtro, saida, extra = [];
const T = arg('t');
if (T !== undefined) {
  // um quadro só, tamanho cheio
  const passo = DE === 'final' ? 120 : 80;
  filtro = `${grade(1, passo, 18)}`;
  saida = path.join(TRAB, `folha-${NOME_DE}-t${T}.jpg`);
  extra = ['-ss', String(T)];
} else {
  const QUADROS = arg('quadros') ? Math.max(1, Math.min(60, +arg('quadros'))) : null;
  const cada = QUADROS ? DUR / QUADROS : +arg('cada', DE === 'final' ? 1 : 2);
  const vertical = VH > VW;
  const esc = DE === 'final' ? 360 / VW : (vertical ? 540 : 960) / VW;
  const cols = DE === 'final' ? 6 : vertical ? 5 : 3, lin = DE === 'final' ? 2 : vertical ? 2 : 4;
  const porFolha = cols * lin;
  const total = Math.floor(DUR / cada) + 1;
  const folhas = Math.ceil(total / porFolha);
  const g = DE === 'final' ? '' : ',' + grade(esc, 160, 15);
  filtro = `${tempo(Math.round(40 / esc / (DE === 'final' ? 2 : 1)))},fps=1/${cada}:start_time=0,scale=${Math.round(VW * esc / 2) * 2}:${Math.round(VH * esc / 2) * 2}${g},`
    + `tpad=stop_mode=add:stop_duration=${porFolha * cada}:color=black,tile=${cols}x${lin}:padding=6:margin=6:color=0x050605`;
  saida = path.join(TRAB, `folha-${NOME_DE}-%02d.jpg`);
  extra = [];
  if (QUADROS || DUR > 600 || cada >= 5) await folhaPulando({ cada, esc, cols, lin, g, total: QUADROS || total });
  fs.writeFileSync(path.join(TRAB, 'filtro-folha.txt'), filtro);
  const r = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', ARQ, '-filter_script:v', path.join(TRAB, 'filtro-folha.txt'), '-frames:v', String(folhas), '-q:v', '3', saida], { stdio: 'inherit' });
  if (r.status !== 0) process.exit(1);
  for (let i = 1; i <= folhas; i++) console.log(saida.replace('%02d', String(i).padStart(2, '0')), `(${(i - 1) * porFolha * cada}s a ${Math.min(DUR, i * porFolha * cada).toFixed(0)}s)`);
  process.exit(0);
}
fs.writeFileSync(path.join(TRAB, 'filtro-folha.txt'), filtro);
const r = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...extra, '-i', ARQ, '-filter_script:v', path.join(TRAB, 'filtro-folha.txt'), '-frames:v', '1', '-q:v', '2', saida], { stdio: 'inherit' });
if (r.status !== 0) process.exit(1);
console.log(saida);

// vídeo longo: um ffmpeg por quadro com -ss ANTES do -i (pula direto pelo índice, sem decodificar o resto), 6 de cada vez;
// depois junta os quadros em folhas de cols x lin
async function folhaPulando({ cada, esc, cols, lin, g, total }) {
  const tmp = path.join(TRAB, 'folha-quadros');
  fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  const hms = (t) => [Math.floor(t / 3600), Math.floor(t / 60) % 60, Math.floor(t % 60)].map((n) => String(n).padStart(2, '0')).join('\\:');
  const W = Math.round(VW * esc / 2) * 2, H = Math.round(VH * esc / 2) * 2;
  const tempos = Array.from({ length: total }, (_, i) => Math.min(DUR - 0.5, (QUADROS_MEIO(cada) + i * cada))).filter((t) => t >= 0);
  const um = (t, i) => new Promise((ok) => {
    const f = `scale=${W}:${H}${g},drawtext=fontfile=${FONTE}:text='${hms(t)}':x=(w-tw)/2:y=h-th-8:fontsize=${Math.round(40 / (DE === 'final' ? 2 : 1))}:fontcolor=white:box=1:boxcolor=black@0.7:boxborderw=6`;
    const p = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', t.toFixed(2), '-i', ARQ, '-frames:v', '1', '-vf', f, '-q:v', '3', path.join(tmp, `q${String(i).padStart(4, '0')}.jpg`)], { windowsHide: true });
    p.on('close', ok); p.on('error', ok);
  });
  let prox = 0;
  await Promise.all(Array.from({ length: 6 }, async () => { while (prox < tempos.length) { const i = prox++; await um(tempos[i], i); } }));
  const porFolha = cols * lin, folhas = Math.ceil(tempos.length / porFolha);
  // quadro que falhou (fim do vídeo etc.) vira preto para não desalinhar a folha
  for (let i = 0; i < folhas * porFolha; i++) {
    const q = path.join(tmp, `q${String(i).padStart(4, '0')}.jpg`);
    if (!fs.existsSync(q)) spawnSync(FFMPEG, ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}`, '-frames:v', '1', q]);
  }
  const r = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', '1', '-i', path.join(tmp, 'q%04d.jpg'),
    '-vf', `tile=${cols}x${lin}:padding=6:margin=6:color=0x050605`, '-frames:v', String(folhas), '-q:v', '3', saida], { stdio: 'inherit' });
  fs.rmSync(tmp, { recursive: true, force: true });
  if (r.status !== 0) process.exit(1);
  for (let i = 1; i <= folhas; i++) {
    const a = tempos[(i - 1) * porFolha], z = tempos[Math.min(tempos.length, i * porFolha) - 1];
    console.log(saida.replace('%02d', String(i).padStart(2, '0')), `(${a.toFixed(0)}s a ${z.toFixed(0)}s)`);
  }
  process.exit(0);
}
// com --quadros, os quadros ficam no meio de cada fatia do vídeo (não pega o 1º quadro preto nem o último)
function QUADROS_MEIO(cada) { return arg('quadros') ? cada / 2 : 0; }
