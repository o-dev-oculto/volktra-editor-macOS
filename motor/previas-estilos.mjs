// =====================================================================================
// VolktraEditor — PRÉVIAS DOS ESTILOS DE VÍDEO (menu "Estilos de vídeo")
// Para cada estilo do motor\visuais.mjs gera 2 vídeos curtos (10 a 20 s) a partir do modelo dele em exemplos\:
//   interface\publico\estilos\previas\<id>-vertical.mp4    (540x960)
//   interface\publico\estilos\previas\<id>-horizontal.mp4  (960x540)
// A tela mostra os dois lado a lado para comparar. Leves (≈1 MB cada): vão junto no pacote.
//
// Uso (na pasta principal):
//   node motor\previas-estilos.mjs                       todos os estilos que ainda não têm prévia (ou cujo modelo mudou)
//   node motor\previas-estilos.mjs --estilo quiz,neon    só esses
//   node motor\previas-estilos.mjs --orientacao vertical só uma orientação
//   node motor\previas-estilos.mjs --refazer             gera de novo mesmo se já existir
//   node motor\previas-estilos.mjs --listar              mostra o que tem e o que falta
// Trabalho em exemplos\<modelo>\trabalho\previa-<orientação>\ (pode apagar; o "Limpar arquivos temporários" limpa).
// =====================================================================================
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { RAIZ, exigirFfmpeg } from './dependencias.mjs';
import { pastaExemplo, PASTA_PREMIUM } from './premium.mjs';

const FFMPEG = exigirFfmpeg();
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const tem = (n) => process.argv.includes('--' + n);
const { ESTILOS } = await import(pathToFileURL(path.join(RAIZ, 'motor', 'visuais.mjs')).href + `?v=${Date.now()}`);

// prévias dos estilos do Kit Premium ficam no kit (premium\\publico\\estilos\\previas); as dos estilos do usuário, na tela
const pastaPrevias = (id) => (modeloDoEstilo(id).startsWith(PASTA_PREMIUM + path.sep) ? path.join(PASTA_PREMIUM, 'publico', 'estilos', 'previas') : path.join(RAIZ, 'interface', 'publico', 'estilos', 'previas'));
const ALVO = 16, MAXIMO = 20, MINIMO = 10; // segundos
const ORIENTS = ['vertical', 'horizontal'].filter((o) => !arg('orientacao') || arg('orientacao') === o);
const modeloDoEstilo = (id) => pastaExemplo(id === 'padrao' ? 'animado' : `animado-${id}`);
const saidaDe = (id, o) => path.join(pastaPrevias(id), `${id}-${o}.mp4`);
const mtime = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
const log = (...a) => console.log(new Date().toLocaleTimeString('pt-BR'), ...a);

// a prévia está em dia se existe e é mais nova que o modelo e que o estilo (visuais.mjs não conta: muda a toda hora)
function emDia(id, o) {
  const s = mtime(saidaDe(id, o));
  return s > 0 && s >= mtime(path.join(modeloDoEstilo(id), 'edicao.json'));
}

let ids = Object.keys(ESTILOS);
if (arg('estilo')) {
  const pedidos = String(arg('estilo')).split(',').map((s) => s.trim()).filter(Boolean);
  for (const p of pedidos) if (!ESTILOS[p]) console.log(`Aviso: o estilo "${p}" não existe no visuais.mjs.`);
  ids = pedidos.filter((p) => ESTILOS[p]);
}

if (tem('listar')) {
  for (const id of ids) {
    const tem_ = fs.existsSync(path.join(modeloDoEstilo(id), 'edicao.json'));
    console.log(`${id.padEnd(14)} ${tem_ ? '' : '(sem modelo em exemplos\\) '}` + ORIENTS.map((o) => `${o}: ${emDia(id, o) ? 'ok' : fs.existsSync(saidaDe(id, o)) ? 'desatualizada' : 'falta'}`).join(' · '));
  }
  process.exit(0);
}


const erros = [];
for (const id of ids) {
  const modelo = modeloDoEstilo(id);
  if (!fs.existsSync(path.join(modelo, 'edicao.json'))) { console.log(`${id}: sem modelo em ${path.relative(RAIZ, modelo)} — pulei.`); continue; }
  fs.mkdirSync(pastaPrevias(id), { recursive: true });
  for (const o of ORIENTS) {
    if (!tem('refazer') && emDia(id, o)) { log(`${id} ${o}: já está pronta.`); continue; }
    try { gerar(id, o, modelo); } catch (e) { erros.push(`${id} ${o}: ${e.message}`); log(`${id} ${o}: ERRO — ${e.message}`); }
  }
}
console.log(erros.length ? `\nTerminou com ${erros.length} erro(s):\n  ${erros.join('\n  ')}` : '\nPrévias prontas.');
process.exit(erros.length ? 1 : 0);

function gerar(id, o, modelo) {
  const trab = path.join(modelo, 'trabalho', `previa-${o}`);
  fs.mkdirSync(trab, { recursive: true });
  if (fs.existsSync(path.join(modelo, 'materiais'))) fs.cpSync(path.join(modelo, 'materiais'), path.join(trab, 'materiais'), { recursive: true });
  const cfg = JSON.parse(fs.readFileSync(path.join(modelo, 'edicao.json'), 'utf8').replace(/^﻿/, ''));
  cfg.orientacao = o;
  delete cfg.duracao; delete cfg.narracao; delete cfg.saida;
  const todas = cfg.cenas || [];

  // 1. duração de cada cena (o motor calcula; --tempos é instantâneo)
  fs.writeFileSync(path.join(trab, 'edicao.json'), JSON.stringify(cfg, null, 1));
  const durs = tempos(trab);
  if (durs.length !== todas.length) throw new Error('não consegui ler a duração das cenas');

  // 2. as primeiras cenas até ~16 s + a cena final (fecha bonito), sem passar de 20 s
  const iFinal = todas.findLastIndex((c) => c.tipo === 'final');
  const escolhidas = []; let total = 0;
  for (let i = 0; i < todas.length; i++) {
    if (i === iFinal) continue;
    if (escolhidas.length && total + durs[i] > ALVO) break;
    escolhidas.push(i); total += durs[i];
  }
  if (iFinal >= 0 && total + durs[iFinal] <= MAXIMO) { escolhidas.push(iFinal); total += durs[iFinal]; }
  // ficou curto: completa com as cenas seguintes (o corte em 20 s segura o resto)
  for (let i = 0; total < MINIMO && i < todas.length; i++) if (!escolhidas.includes(i)) { escolhidas.push(i); total += durs[i]; }
  escolhidas.sort((a, b) => a - b);
  cfg.cenas = escolhidas.map((i) => todas[i]);
  fs.writeFileSync(path.join(trab, 'edicao.json'), JSON.stringify(cfg, null, 1));
  log(`${id} ${o}: ${cfg.cenas.length} de ${todas.length} cenas (~${total.toFixed(1)} s). Desenhando...`);

  // 3. vídeo inteiro (música, efeitos e acabamento do motor)
  const r = spawnSync(process.execPath, [path.join(RAIZ, 'motor', 'animado.mjs'), '--pasta', trab], { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const pronto = path.join(trab, 'video_editado.mp4');
  if (r.status !== 0 || !fs.existsSync(pronto)) {
    fs.writeFileSync(path.join(trab, 'erro.log'), `${r.stdout || ''}\n${r.stderr || ''}`);
    throw new Error(`o animado.mjs falhou (registro em ${path.relative(RAIZ, path.join(trab, 'erro.log'))})`);
  }

  // 4. versão leve para a tela: no máximo 20 s, metade da resolução, som AAC; some no fim se foi cortada
  const dur = Math.min(MAXIMO, duracaoDe(pronto));
  const cortou = duracaoDe(pronto) > MAXIMO + 0.05;
  const escala = o === 'horizontal' ? '960:540' : '540:960';
  const vf = [`scale=${escala}:flags=lanczos`, ...(cortou ? [`fade=t=out:st=${(dur - 0.6).toFixed(2)}:d=0.6`] : [])].join(',');
  const af = cortou ? `afade=t=out:st=${(dur - 0.8).toFixed(2)}:d=0.8` : 'anull';
  const tmp = saidaDe(id, o) + '.tmp.mp4';
  const ok = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', pronto, '-t', dur.toFixed(2), '-vf', vf, '-af', af,
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '27', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '96k', '-ac', '2', '-movflags', '+faststart', tmp], { stdio: 'inherit' }).status === 0;
  if (!ok) throw new Error('o ffmpeg não conseguiu comprimir a prévia');
  fs.renameSync(tmp, saidaDe(id, o));
  // os quadros desenhados (centenas de MB por prévia) não servem mais: fica só o edicao.json e o vídeo inteiro (para conferir com folha.mjs)
  fs.rmSync(path.join(trab, 'trabalho'), { recursive: true, force: true });
  log(`${id} ${o}: pronta (${dur.toFixed(1)} s, ${(fs.statSync(saidaDe(id, o)).size / 1048576).toFixed(1)} MB).`);
}

function tempos(pasta) {
  const r = spawnSync(process.execPath, [path.join(RAIZ, 'motor', 'animado.mjs'), '--pasta', pasta, '--tempos'], { encoding: 'utf8' });
  return [...String(r.stdout).matchAll(/^\s*\d+\.\s+\S+\s+→\s+\S+\s+\(([\d.]+) s\)/gm)].map((m) => +m[1]);
}
function duracaoDe(arq) {
  const info = String(spawnSync(FFMPEG, ['-hide_banner', '-i', arq]).stderr);
  const md = info.match(/Duration: (\d+):(\d+):([\d.]+)/);
  return md ? +md[1] * 3600 + +md[2] * 60 + +md[3] : 0;
}
