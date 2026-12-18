// =====================================================================================
// VolktraEditor — CHAT DA LIVE como sinal de momento bom (Cortes para Shorts)
// Uso (na pasta principal do VolktraEditor):
//   node motor\chat.mjs --pasta video-NOME              baixa o chat do link do pedido (replay do YouTube) e analisa
//   node motor\chat.mjs --pasta video-NOME --analisar   só refaz a análise (trabalho\chat.json)
// De onde vem o chat:
//   - vídeo/VOD do YouTube: replay do chat pelo yt-dlp (live_chat; cada mensagem tem o tempo no vídeo)
//   - live AO VIVO (motor\aovivo.mjs): YouTube pelo yt-dlp (live_chat ao vivo) e Twitch pelo chat público oficial
//     (IRC por WebSocket, login anônimo "justinfan", só leitura); o tempo vem do relógio e é convertido para o ao-vivo.mp4
//   - Twitch VOD / Kick: sem chat (a plataforma não entrega) → os cortes seguem só com fala e áudio
// Saída: trabalho\chat.json = { fonte, total, mensagens: [[t, texto, peso]] } (peso 3 = Super Chat/bits)
// A análise (sinais) conta mensagens por segundo, risadas (kkkk, hahaha, rs, 😂), pedidos de clipe (clipa, clip, corta)
// e espanto (??, !!!, caraca, oloco, wtf). O chat reage uns segundos DEPOIS do momento: por isso as janelas olham para frente.
// =====================================================================================
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolverPasta } from './dependencias.mjs';
import { garantirYtDlp, EXE as YTDLP } from './ytdlp.mjs';

export const ATRASO_CHAT = 4;   // o chat costuma reagir ~4–12 s depois do que aconteceu
const RISADA = /(k{3,}|(ha){2,}|(he){3,}|rs{2,}|😂|🤣|lol|lmao|kkk)/i;
const CLIPE = /\b(clip(a|e|ou|ar)?|corta(r)?|corte|print)\b/i;
const ESPANTO = /(\?{2,}|!{3,}|caraca|caramba|oloco|o loco|meu deus|wtf|omg|nossa|insano|absurdo|que isso)/i;

const arqChat = (pasta) => path.join(pasta, 'trabalho', 'chat.json');
export const lerChat = (pasta) => { try { return JSON.parse(fs.readFileSync(arqChat(pasta), 'utf8')); } catch { return null; } };
function gravarChat(pasta, dados) {
  fs.mkdirSync(path.dirname(arqChat(pasta)), { recursive: true });
  fs.writeFileSync(arqChat(pasta) + '.tmp', JSON.stringify(dados));
  fs.renameSync(arqChat(pasta) + '.tmp', arqChat(pasta));
}

/** texto de uma mensagem do YouTube (runs: texto + emoji) */
function textoYT(msg) {
  return (msg?.runs || []).map((r) => r.text ?? r.emoji?.shortcuts?.[0] ?? r.emoji?.emojiId ?? '').join('').trim();
}
/** linhas do live_chat.json do yt-dlp → [[t (s no vídeo) ou tsMs (relógio), texto, peso]] */
export function lerLiveChatYT(arquivo, { relogio = false } = {}) {
  const lista = [];
  for (const linha of fs.readFileSync(arquivo, 'utf8').split('\n')) {
    if (!linha.trim()) continue;
    let o; try { o = JSON.parse(linha); } catch { continue; }
    const acoes = o.replayChatItemAction?.actions || o.actions || [];
    const off = o.replayChatItemAction?.videoOffsetTimeMsec;
    for (const a of acoes) {
      const it = a.addChatItemAction?.item; if (!it) continue;
      const r = it.liveChatTextMessageRenderer || it.liveChatPaidMessageRenderer || it.liveChatPaidStickerRenderer;
      if (!r) continue;
      const peso = it.liveChatTextMessageRenderer ? 1 : 3;
      const t = relogio ? Math.round(+r.timestampUsec / 1000) : off !== undefined ? +off / 1000 : null;
      if (t === null || !Number.isFinite(t)) continue;
      lista.push([relogio ? t : +t.toFixed(2), textoYT(r.message).slice(0, 120), peso]);
    }
  }
  return lista;
}

/** baixa o replay do chat de um vídeo do YouTube (VOD de live). de = começo do trecho baixado (s) */
export async function baixarReplay({ pasta, link, de = 0 }) {
  await garantirYtDlp();
  const dir = path.join(pasta, 'trabalho');
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) if (f.startsWith('chat-bruto')) fs.rmSync(path.join(dir, f), { force: true });
  await new Promise((ok) => {
    const p = spawn(YTDLP, ['--skip-download', '--write-subs', '--sub-langs', 'live_chat', '--no-warnings', '--no-playlist', '-o', path.join(dir, 'chat-bruto.%(ext)s'), link], { windowsHide: true, stdio: 'ignore' });
    p.on('close', ok); p.on('error', ok);
  });
  const arq = fs.readdirSync(dir).find((f) => f.startsWith('chat-bruto') && f.endsWith('.json'));
  if (!arq) return null; // vídeo sem chat (não foi live, chat desligado, ou plataforma sem replay)
  const mensagens = lerLiveChatYT(path.join(dir, arq)).map(([t, x, p]) => [+(t - de).toFixed(2), x, p]).filter(([t]) => t >= 0);
  fs.rmSync(path.join(dir, arq), { force: true });
  const dados = { fonte: 'youtube-replay', total: mensagens.length, mensagens };
  gravarChat(pasta, dados);
  return dados;
}

// ------------------------------------------------------------------ chat AO VIVO (o aovivo.mjs chama)
/**
 * começa a gravar o chat de uma live. Devolve { parar() }. As mensagens ficam em trabalho\chat-aovivo.jsonl
 * como [tsMs (relógio), texto, peso]; converter(pasta, partes) passa para o tempo do ao-vivo.mp4.
 */
export function gravarChatAoVivo({ pasta, link, plataforma, log = () => {} }) {
  const saida = path.join(pasta, 'trabalho', 'chat-aovivo.jsonl');
  fs.mkdirSync(path.dirname(saida), { recursive: true });
  const escrever = (ts, txt, peso = 1) => fs.appendFileSync(saida, JSON.stringify([ts, String(txt).slice(0, 120), peso]) + '\n');
  if (/twitch\.tv/i.test(link) || plataforma === 'Twitch') {
    const canal = (/twitch\.tv\/([A-Za-z0-9_]+)/i.exec(link) || [])[1]?.toLowerCase();
    if (!canal || typeof WebSocket === 'undefined') return { parar() {} };
    let ws = null, parado = false;
    const conectar = () => {
      if (parado) return;
      ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443');
      ws.onopen = () => { ws.send('CAP REQ :twitch.tv/tags'); ws.send('PASS SCHMOOPIIE'); ws.send('NICK justinfan' + (10000 + Math.floor(Math.random() * 80000))); ws.send('JOIN #' + canal); log('Chat da Twitch conectado (#' + canal + ')'); };
      ws.onmessage = (ev) => {
        for (const l of String(ev.data).split('\r\n')) {
          if (l.startsWith('PING')) { ws.send('PONG :tmi.twitch.tv'); continue; }
          const m = / PRIVMSG #\S+ :(.*)$/.exec(l); if (!m) continue;
          const bits = /(?:^|;)bits=(\d+)/.exec(l);
          escrever(Date.now(), m[1], bits ? 3 : 1);
        }
      };
      ws.onclose = () => { if (!parado) setTimeout(conectar, 5000); };
      ws.onerror = () => {};
    };
    conectar();
    return { parar() { parado = true; try { ws?.close(); } catch {} } };
  }
  if (/youtube\.com|youtu\.be/i.test(link)) {
    // yt-dlp grava o chat da live enquanto ela acontece (live_chat). Lemos o arquivo a cada 15 s.
    const dir = path.join(pasta, 'trabalho', 'chat-ao-vivo');
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    let parado = false, lidas = 0, p = null;
    const iniciar = () => {
      if (parado) return;
      p = spawn(YTDLP, ['--skip-download', '--write-subs', '--sub-langs', 'live_chat', '--no-warnings', '--no-playlist', '--no-part', '-o', path.join(dir, 'chat.%(ext)s'), link], { windowsHide: true, stdio: 'ignore' });
      p.on('close', () => { if (!parado) setTimeout(iniciar, 10000); });
    };
    iniciar();
    log('Chat do YouTube sendo gravado');
    const ler = () => {
      const arq = fs.existsSync(dir) && fs.readdirSync(dir).find((f) => f.endsWith('.json'));
      if (!arq) return;
      const linhas = fs.readFileSync(path.join(dir, arq), 'utf8').split('\n');
      const novas = linhas.slice(lidas, linhas.length - 1); lidas = linhas.length - 1; // a última pode estar pela metade
      if (!novas.length) return;
      const tmp = path.join(dir, 'novas.jsonl'); fs.writeFileSync(tmp, novas.join('\n'));
      for (const [ts, txt, peso] of lerLiveChatYT(tmp, { relogio: true })) escrever(ts, txt, peso);
    };
    const t = setInterval(ler, 15000);
    return { parar() { parado = true; clearInterval(t); ler(); try { p?.kill(); } catch {} } };
  }
  return { parar() {} };
}
/**
 * chat gravado ao vivo (relógio) → tempo do ao-vivo.mp4. partes = [{ inicioMs, ini }] (quando cada parte da gravação começou e
 * em que segundo do vídeo final ela começa). Mensagem fora da gravação (antes de começar, numa queda) fica de fora.
 */
export function converterChatAoVivo(pasta, partes) {
  const arq = path.join(pasta, 'trabalho', 'chat-aovivo.jsonl');
  if (!fs.existsSync(arq) || !partes.length) return null;
  const mensagens = [];
  for (const l of fs.readFileSync(arq, 'utf8').split('\n')) {
    if (!l.trim()) continue;
    let m; try { m = JSON.parse(l); } catch { continue; }
    const [ts, txt, peso] = m;
    const p = [...partes].reverse().find((x) => ts >= x.inicioMs);
    if (!p) continue;
    const t = p.ini + (ts - p.inicioMs) / 1000;
    if (p.fim !== undefined && t > p.fim + 20) continue;
    mensagens.push([+t.toFixed(2), txt, peso]);
  }
  mensagens.sort((a, b) => a[0] - b[0]);
  const dados = { fonte: 'ao-vivo', total: mensagens.length, mensagens };
  gravarChat(pasta, dados);
  return dados;
}

// ------------------------------------------------------------------ sinais
/** por segundo: mensagens (com peso), risadas, pedidos de clipe, espanto */
export function sinaisChat(chat, duracao) {
  if (!chat?.mensagens?.length) return null;
  const n = Math.ceil(Math.max(duracao || 0, chat.mensagens.at(-1)[0]) + 1);
  const msgs = new Float32Array(n), risadas = new Float32Array(n), clipe = new Float32Array(n), espanto = new Float32Array(n);
  for (const [t, txt, peso] of chat.mensagens) {
    const s = Math.floor(t); if (s < 0 || s >= n) continue;
    msgs[s] += peso || 1;
    if (RISADA.test(txt)) risadas[s]++;
    if (CLIPE.test(txt)) clipe[s] += 2;
    if (ESPANTO.test(txt)) espanto[s]++;
  }
  return { n, msgs, risadas, clipe, espanto };
}
/** nota do chat para um trecho [t0, t1] do vídeo (olha ATRASO_CHAT a +15 s depois, porque o chat reage atrasado) */
export function notaChat(sinais, t0, t1) {
  if (!sinais) return { msgs: 0, risadas: 0, clipe: 0, espanto: 0, total: 0 };
  const a = Math.max(0, Math.floor(t0 + ATRASO_CHAT)), b = Math.min(sinais.n, Math.ceil(t1 + 15));
  let msgs = 0, risadas = 0, clipe = 0, espanto = 0;
  for (let s = a; s < b; s++) { msgs += sinais.msgs[s]; risadas += sinais.risadas[s]; clipe += sinais.clipe[s]; espanto += sinais.espanto[s]; }
  const seg = Math.max(1, b - a);
  return { msgs, risadas, clipe, espanto, total: (msgs + risadas * 2 + clipe * 2 + espanto) / seg * 60 }; // "reações por minuto"
}
/** ritmo normal do chat em volta de t (média de reações por minuto em ±5 min): um pico só conta se for ACIMA do normal */
export function baseChat(sinais, t) {
  const a = Math.max(0, Math.floor(t - 300)), b = Math.min(sinais.n, Math.ceil(t + 300));
  let s = 0; for (let i = a; i < b; i++) s += sinais.msgs[i] + sinais.risadas[i] * 2 + sinais.clipe[i] * 2 + sinais.espanto[i];
  return Math.max(3, s / Math.max(1, b - a) * 60);
}
/** força do chat num trecho: quantas vezes acima do normal (1 = normal) + bônus por risada/clipe/Super Chat */
export function forcaChat(sinais, t0, t1) {
  if (!sinais) return 0;
  const nc = notaChat(sinais, t0, t1);
  return nc.total / baseChat(sinais, (t0 + t1) / 2);
}
/** os N picos do chat (janelas de 20 s, separadas por 60 s; acima do ritmo normal), com até 3 mensagens de exemplo */
export function picosChat(chat, sinais, n = 10) {
  if (!sinais) return [];
  const janelas = [];
  // janela de chat [t, t+20] = momento do vídeo [t-ATRASO, t+5] (o chat reage depois)
  for (let t = 0; t + 20 <= sinais.n; t += 5) janelas.push({ t, nota: forcaChat(sinais, t - ATRASO_CHAT, t + 5), rpm: notaChat(sinais, t - ATRASO_CHAT, t + 5).total });
  const top = [];
  for (const j of janelas.sort((a, b) => b.nota - a.nota)) {
    if (top.length >= n) break;
    if (top.every((x) => Math.abs(x.t - j.t) >= 60)) top.push(j);
  }
  return top.sort((a, b) => a.t - b.t).map((j) => ({
    t: j.t, nota: j.nota, rpm: j.rpm,
    exemplos: chat.mensagens.filter(([t, x]) => t >= j.t && t < j.t + 20 && x && x.length <= 40).sort((a, b) => b[2] - a[2]).slice(0, 3).map((m) => m[1]),
  }));
}

// ------------------------------------------------------------------ terminal
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : undefined; };
  const pasta = resolverPasta(arg('pasta'));
  let ped = {}; try { ped = JSON.parse(fs.readFileSync(path.join(pasta, 'pedido.json'), 'utf8')); } catch {}
  try {
    if (!process.argv.includes('--analisar')) {
      const link = arg('link') || ped.link;
      if (!link) { console.log('Sem link: o chat só existe em vídeo baixado por link (live do YouTube).'); process.exit(0); }
      const d = await baixarReplay({ pasta, link, de: ped.trecho?.de || 0 });
      console.log(d ? `Chat: ${d.total} mensagens` : 'Esse vídeo não tem chat (não foi live, ou a plataforma não entrega o replay).');
    }
    const chat = lerChat(pasta);
    if (chat) for (const p of picosChat(chat, sinaisChat(chat), 10)) console.log(`  ${Math.floor(p.t / 60)}:${String(Math.floor(p.t % 60)).padStart(2, '0')}  ${p.nota.toFixed(1)}x o normal (${p.rpm.toFixed(0)} reações/min)  ${p.exemplos.join(' | ')}`);
  } catch (e) { console.log(e.message); process.exit(1); }
}
