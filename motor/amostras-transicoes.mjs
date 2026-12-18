// =====================================================================================
// VolktraEditor — gera as PRÉVIAS da aba "Transições" do painel (uma vez; refazer se mudar alguma transição)
// Usa o próprio motor (animado.mjs) para montar um vídeo com todas as trocas e corta um clipe curto de cada uma.
//   node motor\amostras-transicoes.mjs
// Saída: interface\publico\transicoes\<nome>.mp4 (270x480, sem som, em loop na tela)
// =====================================================================================
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { exigirFfmpeg } from './dependencias.mjs';
import { TRANSICOES } from './visuais.mjs';

const MOTOR = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(MOTOR, '..');
const FFMPEG = exigirFfmpeg();
const TRAB = path.join(RAIZ, 'interface', 'amostras-trabalho');
const SAIDA = path.join(RAIZ, 'premium', 'publico', 'transicoes'); // amostras das transições do Kit Premium
fs.mkdirSync(TRAB, { recursive: true }); fs.mkdirSync(SAIDA, { recursive: true });

const lista = Object.keys(TRANSICOES).filter((t) => t !== 'misturar');
const DUR = 1.6;
const icones = ['estrela', 'raio', 'coracao', 'alvo', 'trofeu', 'lampada', 'fogo', 'mundo', 'presente', 'sino', 'joia', 'play', 'escudo'];
// estilo Pixel Pop: o fundo alterna lavanda/azul a cada cena, então a troca fica bem visível
const cenas = [{ tipo: 'texto', txt: '*A*', tamanho: 420, icone: icones[0], dur: DUR, som: false }];
lista.forEach((tr, i) => cenas.push({ tipo: 'texto', txt: i % 2 ? '*A*' : '*B*', tamanho: 420, icone: icones[(i + 1) % icones.length], dur: DUR, transicao: tr, som: false }));
fs.writeFileSync(path.join(TRAB, 'edicao.json'), JSON.stringify({ tipo: 'animado', estilo: 'pixel', musica: false, efeitosSonoros: false, zoomInicio: false, whooshInicio: false, cenas }, null, 1));

console.log('Desenhando as transições...');
const r = spawnSync(process.execPath, [path.join(MOTOR, 'animado.mjs'), '--pasta', path.relative(RAIZ, TRAB)], { stdio: 'inherit', cwd: RAIZ });
if (r.status !== 0) process.exit(1);
lista.forEach((tr, i) => {
  const b = DUR * (i + 1); // instante da troca
  const ok = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', (b - 0.75).toFixed(2), '-t', '1.6', '-i', path.join(TRAB, 'video_editado.mp4'),
    '-vf', 'scale=270:480:flags=lanczos', '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(SAIDA, `${tr}.mp4`)]).status === 0;
  console.log(ok ? `  ${tr}.mp4` : `  FALHOU: ${tr}`);
});
fs.rmSync(TRAB, { recursive: true, force: true });
console.log('Prévias em', SAIDA);
