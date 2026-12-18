// =====================================================================================
// VolktraEditor — baixar vídeo por LINK (YouTube, Twitch, Kick e os outros sites que o yt-dlp aceita) para os Cortes.
// Usa o yt-dlp.exe (programa de linha de comando; roda sozinho, não precisa instalar Python). Ele fica em
// %APPDATA%\VolktraEditor\bin\ (fora do pacote), é baixado do GitHub oficial no 1º uso e atualizado a cada 7 dias
// (os sites mudam e o yt-dlp antigo para de funcionar).
// Responsabilidade do usuário: usar com vídeos/lives dele ou com permissão do dono (avisado na tela).
//
// Terminal: node motor\ytdlp.mjs --info LINK
//           node motor\ytdlp.mjs --pasta video-X --link LINK [--de 1:00:00 --ate 1:30:00]
// =====================================================================================
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ffmpeg, resolverPasta } from './dependencias.mjs';
import { PASTA_APP, WINDOWS, MAC, matarArvore } from './plataforma.mjs';

export const PASTA_BIN = path.join(PASTA_APP, 'bin');
export const EXE = path.join(PASTA_BIN, WINDOWS ? 'yt-dlp.exe' : 'yt-dlp');
// Mac: "yt-dlp_macos" (programa pronto, não precisa de Python) · Linux: "yt-dlp_linux" (x64) / "yt-dlp_linux_aarch64"
const ARQ_EXE = WINDOWS ? 'yt-dlp.exe' : MAC ? 'yt-dlp_macos' : process.arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
const URL_EXE = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/' + ARQ_EXE;
const ATUALIZAR_DIAS = 7;

/** baixa o yt-dlp.exe na 1ª vez; atualiza (-U) se tiver mais de 7 dias */
export async function garantirYtDlp({ log = () => {} } = {}) {
  fs.mkdirSync(PASTA_BIN, { recursive: true });
  if (!fs.existsSync(EXE)) {
    log('Baixando o yt-dlp (só na primeira vez, ~18 MB)...');
    const r = await fetch(URL_EXE, { redirect: 'follow' });
    if (!r.ok) throw new Error('Não consegui baixar o yt-dlp (sem internet?). Tente de novo.');
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 1_000_000) throw new Error('O download do yt-dlp veio incompleto. Tente de novo.');
    fs.writeFileSync(EXE + '.parcial', buf);
    fs.renameSync(EXE + '.parcial', EXE);
    if (!WINDOWS) fs.chmodSync(EXE, 0o755);
    return EXE;
  }
  const idade = Date.now() - fs.statSync(EXE).mtimeMs;
  if (idade > ATUALIZAR_DIAS * 86_400_000) {
    log('Atualizando o yt-dlp...');
    spawnSync(EXE, ['-U'], { windowsHide: true, timeout: 120_000 });
    try { fs.utimesSync(EXE, new Date(), new Date()); } catch {}
  }
  return EXE;
}

/** "1:02:03" | "62:03" | "3723" → segundos */
export function segundos(txt) {
  const s = String(txt ?? '').trim();
  if (!s) return null;
  if (!/^\d{1,3}(:\d{1,2}){0,2}(\.\d+)?$/.test(s)) throw new Error(`Tempo inválido: "${s}" (use 1:02:03).`);
  return s.split(':').reduce((t, p) => t * 60 + Number(p), 0);
}
const hms = (s) => `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const plataformaDe = (extractor = '', url = '') => {
  const e = `${extractor} ${url}`.toLowerCase();
  return /youtube|youtu\.be/.test(e) ? 'YouTube' : /twitch/.test(e) ? 'Twitch' : /kick/.test(e) ? 'Kick' : /tiktok/.test(e) ? 'TikTok' : /instagram/.test(e) ? 'Instagram' : /facebook|fb\.watch/.test(e) ? 'Facebook' : extractor || 'Link';
};

/** traduz os erros mais comuns do yt-dlp */
export function traduzirErroYtDlp(txt) {
  const t = String(txt || '');
  if (/is not a valid URL|Unsupported URL/i.test(t)) return 'Esse link não é de um vídeo que eu consiga baixar.';
  if (/Private video|private/i.test(t) && /video/i.test(t)) return 'O vídeo é privado.';
  if (/members[- ]only|subscriber|sub-only|requires? (a )?subscription/i.test(t)) return 'O vídeo é só para membros/inscritos pagantes.';
  if (/Sign in to confirm your age|age[- ]restricted/i.test(t)) return 'O vídeo tem restrição de idade (precisa de login).';
  if (/Sign in to confirm you.re not a bot|confirm you are not a bot/i.test(t)) return 'O YouTube pediu para confirmar que não é robô. Espere alguns minutos e tente de novo.';
  if (/This live event will begin|Premieres in|is_upcoming/i.test(t)) return 'Essa live ainda não começou.';
  if (/Video unavailable|video is unavailable|has been removed|does not exist|404/i.test(t)) return 'O vídeo não existe mais ou não está disponível.';
  if (/HTTP Error 403/i.test(t)) return 'O site recusou o download (403). Tente de novo em alguns minutos.';
  if (/getaddrinfo|Unable to download webpage|timed out|Connection/i.test(t)) return 'Sem conexão com o site. Confira a internet.';
  const ultima = t.split('\n').filter((l) => /ERROR/.test(l)).pop();
  return ultima ? ultima.replace(/^.*?ERROR:\s*/, '').slice(0, 220) : 'O download falhou.';
}

function rodar(args, { aoLinha, aoErro, sinal } = {}) {
  return new Promise((ok, falha) => {
    const p = spawn(EXE, args, { windowsHide: true });
    let saida = '', erro = '', resto = '', restoErro = '';
    sinal?.addEventListener?.('abort', () => { try { matarArvore(p); } catch {} });
    p.stdout.on('data', (b) => {
      const txt = b.toString('utf8'); saida += txt;
      resto += txt; const linhas = resto.split(/\r?\n|\r/); resto = linhas.pop();
      for (const l of linhas) aoLinha?.(l);
    });
    p.stderr.on('data', (b) => {
      const txt = b.toString('utf8'); erro += txt; if (erro.length > 50_000) erro = erro.slice(-50_000);
      if (aoErro) { restoErro += txt; const linhas = restoErro.split(/\r?\n|\r/); restoErro = linhas.pop(); for (const l of linhas) aoErro(l); }
    });
    p.on('error', (e) => falha(e));
    p.on('close', (cod) => (cod === 0 ? ok(saida) : falha(new Error(sinal?.aborted ? 'Download cancelado.' : traduzirErroYtDlp(erro || saida)))));
  });
}

/** informações do vídeo (sem baixar) */
export async function info(link) {
  await garantirYtDlp();
  const txt = await rodar(['-J', '--no-playlist', '--no-warnings', '--skip-download', String(link)]);
  const j = JSON.parse(txt);
  if (j._type === 'playlist') throw new Error('Esse link é de uma playlist/canal. Cole o link de UM vídeo ou live.');
  return {
    titulo: j.title || '', canal: j.uploader || j.channel || '', duracao: j.duration || null, thumb: j.thumbnail || null,
    plataforma: plataformaDe(j.extractor_key || j.extractor, j.webpage_url || link), link: j.webpage_url || String(link),
    aoVivo: j.is_live === true || j.live_status === 'is_live', foiLive: ['was_live', 'post_live'].includes(j.live_status),
    altura: j.height || null, id: j.id,
  };
}

/**
 * baixa para <pasta>\original.mp4 (até 1080p, H.264 quando tiver). de/ate em segundos = só esse trecho.
 * aoProgresso({ pct, velocidade, eta, fase })
 */
export async function baixar({ pasta, link, de = null, ate = null, aoProgresso = () => {}, sinal } = {}) {
  await garantirYtDlp();
  const destino = path.join(pasta, 'original.mp4');
  const modelo = path.join(pasta, 'trabalho', 'baixando.%(ext)s');
  fs.mkdirSync(path.join(pasta, 'trabalho'), { recursive: true });
  for (const f of fs.readdirSync(path.join(pasta, 'trabalho'))) if (f.startsWith('baixando.')) fs.rmSync(path.join(pasta, 'trabalho', f), { force: true });
  const args = [
    '--no-playlist', '--no-warnings', '--newline', '--no-part', '--no-mtime',
    '-f', 'bv*[height<=1080][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=1080]+ba/b[height<=1080]/b',
    '--merge-output-format', 'mp4', '--ffmpeg-location', path.dirname(ffmpeg()),
    '--progress-template', 'download:VOLKTRA %(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s',
    '-o', modelo,
  ];
  // trecho: o ffmpeg baixa só o pedaço COPIANDO o vídeo (sem --force-keyframes-at-cuts, que recodificava o trecho inteiro e
  // deixava o download várias vezes mais lento). O começo cai no quadro-chave anterior (uns segundos antes): o cortes.mjs corta exato depois.
  const trecho = de !== null || ate !== null;
  if (trecho) args.push('--download-sections', `*${hms(de || 0)}-${ate !== null ? hms(ate) : 'inf'}`);
  args.push(String(link));
  let fase = 'video', ultimoPct = 0;
  aoProgresso({ pct: 0, fase: 'iniciando' });
  // nesse modo o yt-dlp não dá porcentagem: o andamento sai do "time=" do ffmpeg ÷ tamanho do trecho
  let totalTrecho = ate !== null ? ate - (de || 0) : null;
  if (trecho && totalTrecho === null) { try { const d = (await info(link)).duracao; if (d) totalTrecho = Math.max(1, d - (de || 0)); } catch {} }
  const inicio = Date.now();
  const aoErro = !trecho ? undefined : (l) => {
    const m = /time=\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(l); if (!m) return;
    const feito = +m[1] * 3600 + +m[2] * 60 + +m[3];
    const vel = /speed=\s*([\d.]+)x/.exec(l)?.[1];
    if (!totalTrecho) return aoProgresso({ pct: 0, fase: 'trecho', velocidade: `${hms(feito)} baixados`, eta: '' });
    const pct = Math.min(97, (feito / totalTrecho) * 97), seg = (Date.now() - inicio) / 1000;
    const falta = feito > 5 ? Math.max(0, (totalTrecho - feito) * seg / feito) : null;
    aoProgresso({ pct, fase: 'trecho', velocidade: vel ? `${vel}x` : '', eta: falta !== null ? hms(falta) : '' });
  };
  await rodar(args, {
    sinal, aoErro,
    aoLinha: (l) => {
      const m = /^VOLKTRA\s+([\d.]+)%\|([^|]*)\|(.*)$/.exec(l.trim());
      if (m) {
        const pct = +m[1];
        if (pct + 5 < ultimoPct) fase = 'audio'; // terminou o vídeo e começou o áudio
        ultimoPct = pct;
        aoProgresso({ pct: fase === 'audio' ? 90 + pct * 0.08 : Math.min(90, pct * 0.9), velocidade: m[2].trim(), eta: m[3].trim(), fase });
      } else if (/\[Merger\]|\[VideoRemuxer\]|\[FixupM3u8\]/.test(l)) aoProgresso({ pct: 98, fase: 'juntando' });
      else if (/\[download\] Destination|ffmpeg command line/i.test(l) && (de !== null || ate !== null)) aoProgresso({ pct: ultimoPct, fase: 'trecho' });
    },
  });
  const baixado = fs.readdirSync(path.join(pasta, 'trabalho')).find((f) => f.startsWith('baixando.') && /\.(mp4|mkv|webm|mov)$/i.test(f));
  if (!baixado) throw new Error('O download terminou, mas não achei o arquivo.');
  const origem = path.join(pasta, 'trabalho', baixado);
  if (/\.mp4$/i.test(baixado)) fs.renameSync(origem, destino);
  else { // raro: veio em outro formato → remux para mp4
    const r = spawnSync(ffmpeg(), ['-hide_banner', '-loglevel', 'error', '-y', '-i', origem, '-c', 'copy', '-movflags', '+faststart', destino], { windowsHide: true });
    if (r.status !== 0) throw new Error('Não consegui converter o vídeo baixado para MP4.');
    fs.rmSync(origem, { force: true });
  }
  aoProgresso({ pct: 100, fase: 'pronto' });
  return destino;
}

// ------------------------------------------------------------------ terminal
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : undefined; };
  try {
    if (arg('info')) console.log(JSON.stringify(await info(arg('info')), null, 1));
    else {
      const pasta = resolverPasta(arg('pasta'));
      fs.mkdirSync(pasta, { recursive: true });
      let ult = -10;
      const f = await baixar({ pasta, link: arg('link'), de: segundos(arg('de')), ate: segundos(arg('ate')),
        aoProgresso: (p) => { if (p.pct - ult >= 10 || p.fase === 'pronto') { ult = p.pct; console.log(`  ${p.fase} ${Math.round(p.pct)}% ${p.velocidade || ''} ${p.eta ? 'falta ' + p.eta : ''}`); } } });
      console.log('Pronto:', f);
    }
  } catch (e) { console.log(e.message); process.exit(1); }
}
