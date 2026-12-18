// VolktraEditor — APRIMORADOR DE VOZ (tudo local, só ffmpeg; nada de IA paga).
// Limpa a narração gravada pelo usuário e deixa com som de microfone profissional.
//
// Uso no terminal:
//   node motor\voz.mjs --pasta voz-minha-narracao [--ruido medio] [--estilo cinema] [--ambiente 25] [--tom 0]
// (a interface chama a função aprimorarVoz() direto)
//
// Pasta de cada voz (global = pasta principal; de UMA voz = a pasta dela):
//   voz-<nome>\  original (mp3/wav/m4a…), voz.json (ajustes + resultado),
//               voz_aprimorada.mp3 (para usar/postar) e voz_aprimorada.wav (qualidade máxima, para editar)
//   voz-<nome>\trabalho\  sala.wav (eco/ambiente gerado por código) — pode apagar, o motor refaz.
//
// Ajustes:
//   ruido:    auto | nenhum | leve | medio | forte   (medio/forte usam o RNNoise local em motor\modelos\voz-std.rnnn;
//             auto = escolhe pelo diagnóstico: distância entre a voz e o ruído de fundo)
//   estalos:  true = tira estalos de boca e cliques (adeclick). O "forte" já tira.
//   estilo:   natural | microfone | podcast | cinema | radio | telefone
//   ambiente: 0–100  (eco de sala; 0 = seco. Padrão: cinema 22, os outros 0)
//   tom:      -4..+2 (semitons; mantém o timbre, sem ficar "robô")
//   velocidade: 0.8–1.4 (muda a velocidade da fala sem mudar o tom)
//   pausas:   manter | encurtar (pausa máx. 0,45 s) | curtas (máx. 0,25 s) — corta as pausas longas
//   aparar:   true (padrão) = tira o silêncio do começo e do fim (sobra 0,15 s / 0,3 s)
//   graves, presenca, brilho: -6..+6 dB extra por cima do estilo (opcional)
//   Volume final sempre em -14 LUFS (padrão do projeto), pico máximo -1,5 dB, com fade curto nas pontas.
//   Automático: se a gravação estourou (clipping), o adeclip conserta antes de tudo.
//   Com pausas cortadas, sai também original_cortado.mp3 (o original com os mesmos cortes, para comparar).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ffmpeg, resolverPasta } from './dependencias.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..');
const MODELOS = path.join(AQUI, 'modelos');
const MODELO_RUIDO = 'voz-std.rnnn';
const SR = 48000;
const LUFS = -14;
export const EXT_AUDIO = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.opus', '.flac'];

const db = (x) => Math.pow(10, x / 20); // dB → linear (o acompressor usa linear)

// ---------- estilos (o "microfone") ----------
// Tudo é calculado com a voz já levada a ~-20 LUFS, então os limiares valem para qualquer gravação.
export const ESTILOS = {
  natural: {
    nome: 'Natural', ambiente: 0, sala: 'quarto',
    filtros: [
      'highpass=f=75:p=2',
      'equalizer=f=300:t=q:w=1:g=-2',
      'equalizer=f=4500:t=q:w=1:g=2',
      'deesser=i=0.3:m=0.5:f=0.5:s=o',
      `acompressor=threshold=${db(-24)}:ratio=2:attack=10:release=120:makeup=1.2:knee=4`,
    ],
  },
  microfone: {
    nome: 'Microfone de estúdio', ambiente: 0, sala: 'quarto',
    filtros: [
      'highpass=f=80:p=2',
      'bass=g=3:f=110:w=0.7',
      'equalizer=f=320:t=q:w=1.2:g=-3.5',
      'equalizer=f=3200:t=q:w=1:g=3',
      'treble=g=3.5:f=9000:w=0.6',
      'deesser=i=0.45:m=0.5:f=0.5:s=o',
      `acompressor=threshold=${db(-26)}:ratio=3:attack=5:release=90:makeup=2:knee=3`,
    ],
  },
  podcast: {
    nome: 'Podcast', ambiente: 0, sala: 'quarto',
    // quente e macia, de conversa: corpo nos graves, sem agudo "chiado", compressão suave
    filtros: [
      'highpass=f=70:p=2',
      'bass=g=3:f=140:w=0.8',
      'equalizer=f=280:t=q:w=1:g=-2.5',
      'equalizer=f=1800:t=q:w=1.2:g=1.5',
      'equalizer=f=6500:t=q:w=1.5:g=-1',
      'deesser=i=0.4:m=0.5:f=0.5:s=o',
      `acompressor=threshold=${db(-25)}:ratio=2.5:attack=8:release=140:makeup=1.8:knee=5`,
    ],
  },
  telefone: {
    nome: 'Telefone', ambiente: 0, sala: 'quarto',
    // efeito: ligação/rádio de walkie-talkie (só a faixa do meio, comprimida)
    filtros: [
      'highpass=f=320:p=2', 'highpass=f=320:p=2',
      'lowpass=f=3400:p=2', 'lowpass=f=3400:p=2',
      'equalizer=f=1400:t=q:w=1:g=5',
      `acompressor=threshold=${db(-28)}:ratio=6:attack=2:release=50:makeup=3:knee=2`,
    ],
  },
  cinema: {
    nome: 'Cinematográfico', ambiente: 22, sala: 'salao',
    filtros: [
      'highpass=f=60:p=2',
      'bass=g=5.5:f=100:w=0.6',
      'equalizer=f=450:t=q:w=1:g=-3',
      'equalizer=f=2500:t=q:w=1.2:g=2',
      'treble=g=4:f=11000:w=0.6',
      'deesser=i=0.5:m=0.5:f=0.5:s=o',
      `acompressor=threshold=${db(-28)}:ratio=4:attack=3:release=150:makeup=2.5:knee=3`,
    ],
  },
  radio: {
    nome: 'Locutor de rádio', ambiente: 0, sala: 'quarto',
    filtros: [
      'highpass=f=90:p=2',
      'bass=g=6:f=95:w=0.6',
      'equalizer=f=300:t=q:w=1:g=-4',
      'equalizer=f=3000:t=q:w=1:g=4',
      'treble=g=2:f=8000:w=0.6',
      'deesser=i=0.5:m=0.5:f=0.5:s=o',
      `acompressor=threshold=${db(-30)}:ratio=6:attack=2:release=60:makeup=3:knee=2`,
      `acompressor=threshold=${db(-12)}:ratio=10:attack=1:release=40:makeup=1`,
    ],
  },
};

const RUIDO = {
  nenhum: [],
  leve: ['afftdn=nr=10:nf=-45:tn=1'],
  medio: [`arnndn=m=${MODELO_RUIDO}:mix=0.85`, 'afftdn=nr=6:nf=-50:tn=1'],
  forte: ['adeclick', `arnndn=m=${MODELO_RUIDO}:mix=1`, 'afftdn=nr=12:nf=-45:tn=1',
    `agate=threshold=${db(-42)}:ratio=2.5:range=${db(-18)}:attack=8:release=250:knee=4`],
};

// pausa máxima que sobra entre frases (s)
const PAUSA_MAX = { encurtar: 0.45, curtas: 0.25 };
const sim = (v, pad) => (v === undefined || v === null || v === '' ? pad : !(v === false || /^(false|nao|não|0|off)$/i.test(String(v))));

export function normalizarAjustes(a = {}) {
  const estilo = ESTILOS[a.estilo] ? a.estilo : 'microfone';
  const num = (v, min, max, pad) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.min(max, Math.max(min, +v)) : pad);
  return {
    ruido: RUIDO[a.ruido] || a.ruido === 'auto' ? a.ruido : 'medio',
    estalos: sim(a.estalos, false),
    estilo,
    ambiente: Math.round(num(a.ambiente, 0, 100, ESTILOS[estilo].ambiente)),
    tom: Math.round(num(a.tom, -4, 2, 0)),
    velocidade: Math.round(num(a.velocidade, 0.8, 1.4, 1) * 100) / 100,
    pausas: PAUSA_MAX[a.pausas] ? a.pausas : 'manter',
    aparar: sim(a.aparar, true),
    graves: num(a.graves, -6, 6, 0),
    presenca: num(a.presenca, -6, 6, 0),
    brilho: num(a.brilho, -6, 6, 0),
  };
}

// ---------- ffmpeg ----------
function rodar(args, cwd = MODELOS) {
  return new Promise((ok, falha) => {
    const p = spawn(ffmpeg(),['-hide_banner', '-nostdin', ...args], { cwd, windowsHide: true });
    let err = '';
    p.stderr.on('data', (d) => { err += d; if (err.length > 400_000) err = err.slice(-200_000); });
    p.on('error', falha);
    p.on('close', (c) => (c === 0 ? ok(err) : falha(new Error('ffmpeg falhou: ' + err.split('\n').filter(Boolean).slice(-4).join(' | ')))));
  });
}
function lerLoudnorm(txt) {
  const m = txt.match(/\{[^{}]*"input_i"[^{}]*\}/s);
  if (!m) throw new Error('não consegui medir o volume do áudio');
  return JSON.parse(m[0]);
}
const duracaoDe = (txt) => { const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(txt); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : null; };

// áudio inteiro em amostras (mono, 48 kHz, float) — para cortar as pausas com precisão
function decodificar(arq) {
  return new Promise((ok, falha) => {
    const p = spawn(ffmpeg(), ['-hide_banner', '-nostdin', '-loglevel', 'error', '-i', arq, '-ac', '1', '-ar', String(SR), '-f', 'f32le', 'pipe:1'], { windowsHide: true });
    const partes = []; let err = '';
    p.stdout.on('data', (d) => partes.push(d));
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', falha);
    p.on('close', (c) => {
      if (c !== 0) return falha(new Error('ffmpeg falhou ao ler o áudio: ' + err.slice(-300)));
      const b = Buffer.concat(partes);
      ok(new Float32Array(b.buffer, b.byteOffset, Math.floor(b.length / 4)));
    });
  });
}
function gravarWavFloat(arq, amostras) {
  const n = amostras.length;
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(3, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(32, 34); buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  Buffer.from(amostras.buffer, amostras.byteOffset, n * 4).copy(buf, 44);
  fs.writeFileSync(arq, buf);
}

// ---------- diagnóstico da gravação ----------
// mede o volume em janelas de 50 ms: ruído de fundo (as 10% mais baixas), voz (as 10% mais altas) e estouro (pico no teto)
async function diagnosticar(entrada, trabalho) {
  const arq = path.join(trabalho, 'analise.txt');
  await fsp.rm(arq, { force: true });
  await rodar(['-i', entrada, '-af', `aformat=channel_layouts=mono,aresample=${SR},asetnsamples=n=2400:p=0,` +
    'astats=metadata=1:reset=1:measure_perchannel=none:measure_overall=RMS_level+Peak_level,ametadata=mode=print:file=analise.txt',
  '-f', 'null', '-'], trabalho);
  const txt = await fsp.readFile(arq, 'utf8').catch(() => '');
  const rms = [], picos = [];
  for (const m of txt.matchAll(/Overall\.(RMS|Peak)_level=(-?[\d.]+|-?inf)/g)) {
    const v = parseFloat(m[2]); if (!Number.isFinite(v)) continue;
    (m[1] === 'RMS' ? rms : picos).push(v);
  }
  const vivos = rms.filter((v) => v > -95).sort((a, b) => a - b); // tira o silêncio digital (zeros)
  if (vivos.length < 10) return null;
  const pct = (p) => vivos[Math.min(vivos.length - 1, Math.floor(p * vivos.length))];
  const ruido = pct(0.1), voz = pct(0.9);
  const noTeto = picos.filter((v) => v >= -0.3).length;
  return {
    ruidoFundo: +ruido.toFixed(1), voz: +voz.toFixed(1),
    distancia: +(voz - ruido).toFixed(1),          // quanto a voz fica acima do ruído (dB): maior = gravação mais limpa
    estourou: noTeto >= 4, janelasEstouradas: noTeto,
  };
}
// limpeza automática pela distância voz × ruído
const ruidoAuto = (d) => (!d ? 'medio' : d.distancia >= 55 ? 'leve' : d.distancia >= 40 ? 'medio' : 'forte');

// ---------- cortar pausas longas / aparar as pontas ----------
// acha os silêncios na voz já limpa (mesma limpeza do resultado) e corta direto nas amostras do original.
// devolve { arquivo (wav cortado), removido (s) } ou null se não houve corte
async function cortarPausas(entrada, trabalho, aj, preGanho, diag) {
  const max = PAUSA_MAX[aj.pausas] ?? null;
  if (max === null && !aj.aparar) return null;
  const minimo = max !== null ? max + 0.1 : 0.3;
  // limiar de silêncio: ~30 dB abaixo da voz (já com o ganho de entrada), entre -55 e -38 dB
  const limiar = Math.max(-55, Math.min(-38, (diag ? diag.voz + preGanho : -20) - 30));
  const det = await rodar(['-i', entrada, '-af', [`aformat=channel_layouts=mono`, `aresample=${SR}`, `volume=${preGanho.toFixed(2)}dB`,
    ...RUIDO[aj.ruido], `silencedetect=n=${limiar.toFixed(1)}dB:d=${minimo}`].join(','), '-f', 'null', '-']);
  const amostras = await decodificar(entrada);
  const dur = amostras.length / SR;
  const silencios = [];
  let ini = null;
  for (const l of det.split('\n')) {
    const a = /silence_start: (-?[\d.]+)/.exec(l); if (a) ini = Math.max(0, +a[1]);
    const b = /silence_end: ([\d.]+)/.exec(l); if (b && ini !== null) { silencios.push([ini, +b[1]]); ini = null; }
  }
  if (ini !== null) silencios.push([ini, dur]); // silêncio até o fim
  const cortes = [];
  for (const [s, e] of silencios) {
    const comeco = s <= 0.02, fim = e >= dur - 0.02;
    if (comeco && fim) continue; // tudo silêncio: não mexe
    if (comeco) { if (aj.aparar && e - 0.15 > 0.05) cortes.push([0, e - 0.15]); continue; }
    if (fim) { if (aj.aparar && dur - (s + 0.3) > 0.05) cortes.push([s + 0.3, dur]); continue; }
    if (max !== null && e - s > max) cortes.push([s + max / 2, e - max / 2]);
  }
  const removido = cortes.reduce((t, [a, b]) => t + (b - a), 0);
  if (removido < 0.05) return null;
  // junta os pedaços que ficam, com fade de 8 ms em cada emenda (sem estalo)
  const F = Math.round(SR * 0.008);
  const saida = new Float32Array(amostras.length - Math.round(removido * SR) + cortes.length + 8);
  let pos = 0, de = 0;
  const copiar = (i0, i1, fadeIn, fadeOut) => {
    for (let i = i0; i < i1; i++) {
      let g = 1;
      if (fadeIn && i - i0 < F) g = (i - i0) / F;
      if (fadeOut && i1 - i <= F) g = Math.min(g, (i1 - i) / F);
      saida[pos++] = amostras[i] * g;
    }
  };
  for (const [a, b] of cortes) {
    const ia = Math.round(a * SR), ib = Math.round(b * SR);
    if (ia > de) copiar(de, ia, de > 0, true);
    de = Math.max(de, ib);
  }
  if (de < amostras.length) copiar(de, amostras.length, de > 0, false);
  const arquivo = path.join(trabalho, 'cortado.wav');
  gravarWavFloat(arquivo, saida.subarray(0, pos));
  return { arquivo, removido: +removido.toFixed(2), cortes: cortes.length };
}

// ---------- eco/ambiente gerado por código (resposta de impulso estéreo) ----------
function gerarSala(arq, tipo) {
  const cfg = tipo === 'salao'
    ? { rt60: 2.1, pre: 0.028, corte: 0.55, refl: [[0.011, 0.5], [0.019, 0.38], [0.027, 0.3], [0.041, 0.24], [0.058, 0.18]] }
    : { rt60: 0.55, pre: 0.008, corte: 0.35, refl: [[0.004, 0.45], [0.009, 0.33], [0.015, 0.22], [0.022, 0.15]] };
  const n = Math.round(SR * (cfg.pre + cfg.rt60 * 1.1));
  const canais = [new Float32Array(n), new Float32Array(n)];
  let semente = 12345;
  const aleatorio = () => ((semente = (semente * 1103515245 + 12345) >>> 0) / 4294967296) * 2 - 1;
  for (let c = 0; c < 2; c++) {
    const s = canais[c];
    // reflexões iniciais (um pouco diferentes em cada lado = voz mais "larga")
    for (const [t, g] of cfg.refl) {
      const i = Math.round(SR * (t * (c ? 1.13 : 1) + 0.0005));
      if (i < n) s[i] += g * (c ? -1 : 1);
    }
    // cauda: ruído que some exponencialmente e fica mais abafado com o tempo
    let lp = 0;
    const k = Math.log(1000) / cfg.rt60; // -60 dB em rt60
    const ini = Math.round(SR * cfg.pre);
    for (let i = ini; i < n; i++) {
      const t = (i - ini) / SR;
      const a = cfg.corte * Math.exp(-t * 1.6); // abafa com o tempo
      lp += (1 - a) * (aleatorio() - lp) * 0.9;
      const entrada = Math.min(1, t / 0.015); // entrada suave da cauda
      s[i] += lp * Math.exp(-k * t) * 0.6 * entrada;
    }
  }
  // normaliza pela energia (assim o "ambiente" tem volume parecido nos dois tipos de sala)
  let e = 0; for (const s of canais) for (const v of s) e += v * v;
  const g = 1 / Math.sqrt(e / 2);
  const buf = Buffer.alloc(44 + n * 2 * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 8, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(3, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 8, 28); buf.writeUInt16LE(8, 32); buf.writeUInt16LE(32, 34); buf.write('data', 36); buf.writeUInt32LE(n * 8, 40);
  for (let i = 0; i < n; i++) { buf.writeFloatLE(canais[0][i] * g, 44 + i * 8); buf.writeFloatLE(canais[1][i] * g, 48 + i * 8); }
  fs.writeFileSync(arq, buf);
}

// monta o filtro: [0:a] voz  (+ [1:a] sala, se tiver ambiente)  → [saida]
function montarFiltro(aj, preGanho, final) {
  const e = ESTILOS[aj.estilo];
  const mudaTempo = aj.velocidade !== 1;
  const cadeia = [
    `aformat=sample_fmts=fltp:channel_layouts=mono`, `aresample=${SR}`,
    ...(aj.estourou ? ['adeclip=w=55:o=75:a=8:t=10:n=1000'] : []), // conserta o pico achatado (gravação estourada)
    `volume=${preGanho.toFixed(2)}dB`,
    ...(aj.estalos && aj.ruido !== 'forte' ? ['adeclick=w=55:o=75:t=2'] : []),
    ...RUIDO[aj.ruido],
    // tom e velocidade no mesmo filtro (rubberband: mantém o timbre / não muda o tom)
    ...(aj.tom || mudaTempo ? [`rubberband=pitch=${Math.pow(2, aj.tom / 12).toFixed(5)}:tempo=${aj.velocidade}:formant=preserved:pitchq=quality`] : []),
    ...e.filtros,
    ...(aj.graves ? [`bass=g=${aj.graves}:f=120:w=0.7`] : []),
    ...(aj.presenca ? [`equalizer=f=3000:t=q:w=1:g=${aj.presenca}`] : []),
    ...(aj.brilho ? [`treble=g=${aj.brilho}:f=10000:w=0.6`] : []),
  ].join(',');
  const partes = [];
  if (aj.ambiente > 0) {
    // o impulso tem energia 1 (gtype=none: o afir não mexe) → eco ~4 dB acima da voz seca com volume 1.
    // ambiente 22 ≈ -18 dB (eco discreto de trailer) · 50 ≈ -10 dB · 100 ≈ -1 dB (bem molhado)
    const molhado = 0.55 * Math.pow(aj.ambiente / 100, 1.3);
    partes.push(`[0:a]${cadeia},aformat=channel_layouts=stereo,asplit[seco][env]`);
    partes.push(`[env][1:a]afir=gtype=none[cauda]`);
    partes.push(`[cauda]volume=${molhado.toFixed(4)}[cauda2]`);
    partes.push(`[seco][cauda2]amix=inputs=2:weights=1 1:normalize=0:duration=first[mix]`);
  } else partes.push(`[0:a]${cadeia}[mix]`);
  partes.push(`[mix]${final}[saida]`);
  return partes.join(';');
}

// ---------- principal ----------
// pasta: caminho da pasta voz-<nome>; original: nome do arquivo dentro dela
export async function aprimorarVoz(pasta, original, ajustes = {}) {
  const aj = normalizarAjustes(ajustes);
  const entradaOriginal = path.join(pasta, original);
  if (!fs.existsSync(entradaOriginal)) throw new Error(`Não achei ${original} na pasta.`);
  const trabalho = path.join(pasta, 'trabalho');
  await fsp.mkdir(trabalho, { recursive: true });
  const inicio = Date.now();

  // 1) mede o volume original → leva a voz a ~-20 LUFS antes dos filtros
  const m0 = await rodar(['-i', entradaOriginal, '-af', `aformat=channel_layouts=mono,aresample=${SR},loudnorm=I=-20:TP=-1:print_format=json`, '-f', 'null', '-']);
  const antes = lerLoudnorm(m0);
  const dur = duracaoDe(m0);
  const iAntes = Number.isFinite(+antes.input_i) && +antes.input_i > -70 ? +antes.input_i : -30;
  const preGanho = Math.max(-20, Math.min(36, -20 - iAntes));

  // 2) diagnóstico: ruído de fundo e estouro → limpeza automática e conserto do estouro
  const diag = await diagnosticar(entradaOriginal, trabalho).catch(() => null);
  // "proc" = o que os filtros usam de fato (o "aj" guarda o que o usuário escolheu, ex.: ruido "auto")
  const proc = { ...aj, ruido: aj.ruido === 'auto' ? ruidoAuto(diag) : aj.ruido, estourou: !!diag?.estourou };
  if ((proc.ruido === 'medio' || proc.ruido === 'forte') && !fs.existsSync(path.join(MODELOS, MODELO_RUIDO))) proc.ruido = 'leve'; // sem o modelo local, usa o filtro simples

  // 3) corta as pausas longas e apara as pontas (no original, antes dos filtros)
  let entrada = entradaOriginal;
  const corte = await cortarPausas(entradaOriginal, trabalho, proc, preGanho, diag);
  const comparar = path.join(pasta, 'original_cortado.mp3');
  if (corte) {
    entrada = corte.arquivo;
    // o original com os mesmos cortes: o comparador antes × depois fica no mesmo tempo
    await rodar(['-y', '-i', corte.arquivo, '-c:a', 'libmp3lame', '-b:a', '192k', comparar + '.parcial.mp3']);
    await fsp.rm(comparar, { force: true });
    await fsp.rename(comparar + '.parcial.mp3', comparar);
  } else await fsp.rm(comparar, { force: true });

  const entradas = ['-i', entrada];
  if (aj.ambiente > 0) {
    const sala = path.join(trabalho, `sala-${ESTILOS[aj.estilo].sala}.wav`);
    if (!fs.existsSync(sala)) gerarSala(sala, ESTILOS[aj.estilo].sala);
    entradas.push('-i', sala);
  }

  // 4) passa tudo pelos filtros e mede o volume
  // (o loudnorm "de duas passadas" do ffmpeg erra em áudio curto; aqui é ganho exato + limitador de pico)
  const medir = '-14';
  const m1 = await rodar([...entradas, '-filter_complex', montarFiltro(proc, preGanho, `loudnorm=I=${medir}:print_format=json`), '-map', '[saida]', '-f', 'null', '-']);
  const iMeio = +lerLoudnorm(m1).input_i;
  const limitador = `alimiter=limit=${db(-1.5).toFixed(4)}:attack=2:release=60:level=false`;
  const ganho = (i) => Math.max(-30, Math.min(30, LUFS - (Number.isFinite(i) && i > -70 ? i : LUFS)));

  // 5) gera o resultado em -14 LUFS (pico máx. -1,5 dB)
  const wav = path.join(pasta, 'voz_aprimorada.wav'), mp3 = path.join(pasta, 'voz_aprimorada.mp3');
  const canais = aj.ambiente > 0 ? '2' : '1';
  const tmp1 = wav + '.parcial1.wav', tmp2 = wav + '.parcial2.wav';
  await rodar(['-y', ...entradas, '-filter_complex', montarFiltro(proc, preGanho, `volume=${ganho(iMeio).toFixed(2)}dB,${limitador}`),
    '-map', '[saida]', '-ac', canais, '-c:a', 'pcm_s24le', tmp1]);
  // confere o volume (se o limitador comeu volume, corrige mais um pouco) e põe um fade curto nas pontas
  const mFim = await rodar(['-i', tmp1, '-af', `loudnorm=I=${medir}:print_format=json`, '-f', 'null', '-']);
  const iFim = +lerLoudnorm(mFim).input_i;
  const durFinal = duracaoDe(mFim) || dur || 0;
  const fades = durFinal > 1 ? `afade=t=in:d=0.04,afade=t=out:st=${(durFinal - 0.25).toFixed(3)}:d=0.25,` : '';
  const corrige = Math.abs(ganho(iFim)) > 0.3 ? ganho(iFim) : 0;
  await rodar(['-y', '-i', tmp1, '-af', `${fades}volume=${corrige.toFixed(2)}dB,${limitador}`, '-c:a', 'pcm_s24le', tmp2]);
  await fsp.rm(tmp1, { force: true });
  await fsp.rm(wav, { force: true });
  await fsp.rename(tmp2, wav);
  await rodar(['-y', '-i', wav, '-c:a', 'libmp3lame', '-b:a', '256k', mp3 + '.parcial.mp3']);
  await fsp.rm(mp3, { force: true });
  await fsp.rename(mp3 + '.parcial.mp3', mp3);

  // mede o resultado
  const m2 = await rodar(['-i', mp3, '-af', 'loudnorm=I=-14:print_format=json', '-f', 'null', '-']);
  const depois = lerLoudnorm(m2);
  const resultado = {
    ajustes: aj, original, duracao: dur, duracaoFinal: +durFinal.toFixed(2),
    ruidoUsado: proc.ruido,
    diagnostico: diag ? { ruidoFundo: diag.ruidoFundo, distancia: diag.distancia, estourou: diag.estourou } : null,
    pausas: corte ? { removido: corte.removido, cortes: corte.cortes } : null,
    comparar: corte ? 'original_cortado.mp3' : null, // o que o comparador usa como "Original"
    antes: { lufs: +(+antes.input_i).toFixed(1), pico: +(+antes.input_tp).toFixed(1) },
    depois: { lufs: +(+depois.input_i).toFixed(1), pico: +(+depois.input_tp).toFixed(1) },
    segundos: +((Date.now() - inicio) / 1000).toFixed(1),
    feitoEm: new Date().toISOString(),
  };
  // guarda no voz.json
  const arqInfo = path.join(pasta, 'voz.json');
  let info = {};
  try { info = JSON.parse(await fsp.readFile(arqInfo, 'utf8')); } catch {}
  Object.assign(info, { original, ultimo: resultado, status: 'pronto' });
  await fsp.writeFile(arqInfo, JSON.stringify(info, null, 1), 'utf8');
  return resultado;
}

// ---------- terminal ----------
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : undefined; };
  const nomePasta = arg('pasta');
  if (!nomePasta) {
    console.log('Uso: node motor\\voz.mjs --pasta voz-<nome> [--ruido auto|leve|medio|forte|nenhum] [--estalos sim|nao]\n' +
      '       [--estilo natural|microfone|podcast|cinema|radio|telefone] [--ambiente 0-100] [--tom -4..2] [--velocidade 0.8-1.4]\n' +
      '       [--pausas manter|encurtar|curtas] [--aparar sim|nao] [--graves -6..6] [--presenca -6..6] [--brilho -6..6]');
    process.exit(1);
  }
  const pasta = resolverPasta(nomePasta);
  let info = {};
  try { info = JSON.parse(fs.readFileSync(path.join(pasta, 'voz.json'), 'utf8')); } catch {}
  const original = arg('arquivo') || info.original
    || fs.readdirSync(pasta).find((a) => EXT_AUDIO.includes(path.extname(a).toLowerCase()) && !/^(voz_aprimorada|original_cortado)\./.test(a));
  if (!original) { console.log('Nenhum áudio na pasta.'); process.exit(1); }
  const ajustes = { ...(info.ultimo?.ajustes || {}) };
  if (arg('estilo') && arg('ambiente') === undefined) delete ajustes.ambiente; // trocou o estilo: usa o ambiente dele
  for (const k of ['ruido', 'estalos', 'estilo', 'ambiente', 'tom', 'velocidade', 'pausas', 'aparar', 'graves', 'presenca', 'brilho']) if (arg(k) !== undefined) ajustes[k] = arg(k);
  console.log(`Aprimorando ${original}…`);
  aprimorarVoz(pasta, original, ajustes).then((r) => {
    console.log(`Pronto em ${r.segundos}s → ${path.join(nomePasta, 'voz_aprimorada.mp3')}`);
    console.log(`Volume: ${r.antes.lufs} → ${r.depois.lufs} LUFS · duração ${r.duracao?.toFixed(1)} → ${r.duracaoFinal} s · limpeza usada: ${r.ruidoUsado}`);
    if (r.diagnostico) console.log(`Diagnóstico: voz ${r.diagnostico.distancia} dB acima do ruído de fundo (${r.diagnostico.ruidoFundo} dB)${r.diagnostico.estourou ? ' · ESTOUROU (consertado)' : ''}`);
    if (r.pausas) console.log(`Pausas: ${r.pausas.cortes} cortes, ${r.pausas.removido} s a menos`);
    console.log(`Ajustes: ${JSON.stringify(r.ajustes)}`);
  }).catch((e) => { console.error(e.message); process.exit(1); });
}
