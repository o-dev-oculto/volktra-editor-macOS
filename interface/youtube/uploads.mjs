// Módulo YouTube — aba UPLOAD: fila local → envio "resumable" (videos.insert, uploadType=resumable), agendamento,
// thumbnail (thumbnails.set) e retomada depois de fechar o app (a session URI fica no banco).
// Protocolo resumable do Google:
//   1) POST .../upload/youtube/v3/videos?uploadType=resumable&part=snippet,status  (metadados) → Location = session URI
//      (é aqui que o Google cobra os 1.600 créditos)
//   2) PUT session URI com pedaços (múltiplos de 256 KiB) e Content-Range → 308 (Range: bytes=0-N) até 200/201 = vídeo
//   3) retomar: PUT session URI vazio com "Content-Range: bytes */TOTAL" → 308 diz até onde chegou
// Retry com espera exponencial em erro 5xx/rede. Erro de cota/limite NUNCA tenta de novo sozinho.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { motivoDoErro, mensagemDoErro } from './google.mjs';
import { ESCOPOS } from './oauth.mjs';
import { validarSeo, limparTags } from './seo.mjs';
import { pastaDados } from './armazem.mjs';

export const UPLOAD_URL = 'https://www.googleapis.com/upload/youtube/v3/videos';
export const THUMB_URL = 'https://www.googleapis.com/upload/youtube/v3/thumbnails/set';
export const PEDACO = 8 * 1024 * 1024;            // 8 MiB (múltiplo de 256 KiB, exigido pelo Google)
export const THUMB_MAX = 2 * 1024 * 1024;         // thumbnail: até 2 MB, JPG ou PNG
const TENTATIVAS = 6;                              // 1, 2, 4, 8, 16, 32 s
const EDITAVEIS = ['rascunho', 'na-fila', 'pausado', 'erro'];
const PUBLICACOES = ['privado', 'naoListado', 'publico', 'agendar'];

const erro = (msg, codigo, extra = {}) => Object.assign(new Error(msg), { codigo, ...extra });

/** metadados da fila → recurso do videos.insert ({ snippet, status }). Lança erro se faltar algo. */
export function montarRecurso(meta, agora = new Date()) {
  const tags = limparTags(meta.tags || []);
  const problemas = validarSeo({ titulo: meta.titulo, descricao: meta.descricao || '', tags });
  if (typeof meta.paraCriancas !== 'boolean') problemas.push('Diga se o vídeo é feito para crianças (regra do YouTube/COPPA).');
  const pub = PUBLICACOES.includes(meta.publicacao) ? meta.publicacao : 'privado';
  let publishAt = null;
  if (pub === 'agendar') {
    const t = new Date(meta.publicarEm || '');
    if (Number.isNaN(t.getTime())) problemas.push('Escolha a data e a hora da publicação.');
    else if (t.getTime() < agora.getTime() + 10 * 60_000) problemas.push('O agendamento precisa ser pelo menos 10 minutos no futuro.');
    else publishAt = t.toISOString().replace(/\.\d{3}Z$/, 'Z');
  }
  if (problemas.length) throw erro(problemas.join(' '), 'invalido');
  const snippet = { title: String(meta.titulo).trim(), description: String(meta.descricao || ''), categoryId: String(meta.categoriaId || '22') };
  if (tags.length) snippet.tags = tags;
  if (meta.idioma) { snippet.defaultLanguage = meta.idioma; snippet.defaultAudioLanguage = meta.idioma; }
  const status = {
    privacyStatus: pub === 'publico' ? 'public' : pub === 'naoListado' ? 'unlisted' : 'private',
    selfDeclaredMadeForKids: meta.paraCriancas, embeddable: true,
  };
  if (publishAt) status.publishAt = publishAt; // agendado = privado + publishAt (o YouTube publica sozinho)
  return { snippet, status };
}
/** "bytes=0-1048575" → 1048576 (próximo byte a enviar) */
export function proximoByte(range) {
  const m = /bytes=\d+-(\d+)/.exec(String(range || ''));
  return m ? Number(m[1]) + 1 : 0;
}
const tipoVideo = (f) => ({ '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.avi': 'video/x-msvideo', '.m4v': 'video/mp4' }[path.extname(f).toLowerCase()] || 'application/octet-stream');
const tituloDoArquivo = (f) => path.basename(f, path.extname(f)).replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Vídeo';

export function criarUploads({ db, servico, cota, fetch: f = globalThis.fetch, dormir = (ms) => new Promise((r) => setTimeout(r, ms)), ffmpeg = null, log = () => {}, agora = () => new Date() }) {
  const linha = (id) => db.prepare('SELECT * FROM upload_queue WHERE id = ?').get(id);
  const marcar = (id, campos) => {
    const k = Object.keys(campos);
    db.prepare(`UPDATE upload_queue SET ${k.map((c) => c + ' = ?').join(', ')}, updated_at = ? WHERE id = ?`).run(...k.map((c) => campos[c]), agora().toISOString(), id);
  };
  let rodando = null, atual = null; // atual = { id, controle: AbortController }
  const pausas = new Set();

  function publico(r) {
    const meta = JSON.parse(r.metadata_json || '{}');
    return {
      id: r.id, conexaoId: r.connection_id, arquivo: r.file_path, nome: path.basename(r.file_path), existe: fs.existsSync(r.file_path),
      tamanho: r.file_size, enviado: r.bytes_sent || 0, thumb: r.thumb_path ? path.basename(r.thumb_path) : null,
      meta, status: r.status, videoId: r.video_id, erro: r.error, aviso: r.warning, sessao: !!r.session_uri,
      editavel: EDITAVEIS.includes(r.status) && !r.session_uri, criadoEm: r.created_at, atualizadoEm: r.updated_at,
      emAndamento: atual?.id === r.id,
    };
  }
  const listar = () => db.prepare('SELECT * FROM upload_queue ORDER BY created_at, rowid').all().map(publico);
  const item = (id) => { const r = linha(id); if (!r) throw erro('Item não encontrado na fila.', 'naoEncontrado'); return r; };

  /** acrescenta arquivos à fila como rascunho. projeto = pasta video-* (dá título e roteiro para o Claude) */
  function adicionar(arquivos, { conexaoId = null, projetos = {} } = {}) {
    const novos = [];
    for (const arq of arquivos) {
      if (!fs.existsSync(arq)) continue;
      const ja = db.prepare("SELECT id FROM upload_queue WHERE file_path = ? AND status != 'pronto'").get(arq);
      if (ja) { novos.push(ja.id); continue; }
      const p = projetos[arq] || {};
      const meta = { titulo: (p.titulo || tituloDoArquivo(arq)).slice(0, 100), descricao: '', tags: [], categoriaId: '22', idioma: 'pt', paraCriancas: false, publicacao: 'privado', publicarEm: null, projeto: p.pasta || null, orientacao: p.orientacao || null };
      const id = 'u_' + crypto.randomBytes(5).toString('hex');
      const t = agora().toISOString();
      db.prepare('INSERT INTO upload_queue(id, connection_id, file_path, thumb_path, metadata_json, publish_at, status, file_size, bytes_sent, created_at, updated_at) VALUES (?, ?, ?, NULL, ?, NULL, ?, ?, 0, ?, ?)')
        .run(id, conexaoId, arq, JSON.stringify(meta), 'rascunho', fs.statSync(arq).size, t, t);
      novos.push(id);
    }
    return novos;
  }

  /** muda os metadados (só antes de começar a enviar: depois, o título etc. mudam na aba SEO) */
  function atualizar(id, d = {}) {
    const r = item(id);
    if (!EDITAVEIS.includes(r.status) || r.session_uri)
      throw erro('O envio já começou: título, descrição e tags agora só mudam pela aba SEO (depois que o vídeo subir).', 'travado');
    const meta = JSON.parse(r.metadata_json || '{}');
    for (const k of ['titulo', 'descricao', 'categoriaId', 'idioma', 'publicacao', 'publicarEm']) if (d[k] !== undefined) meta[k] = d[k] === null ? null : String(d[k]);
    if (d.tags !== undefined) meta.tags = limparTags(d.tags);
    if (d.paraCriancas !== undefined) meta.paraCriancas = d.paraCriancas === true || d.paraCriancas === 'true';
    const campos = { metadata_json: JSON.stringify(meta), publish_at: meta.publicacao === 'agendar' ? meta.publicarEm : null };
    if (d.conexaoId !== undefined) campos.connection_id = d.conexaoId || null;
    if (r.status === 'erro') { campos.status = 'rascunho'; campos.error = null; }
    marcar(id, campos);
    return publico(linha(id));
  }
  function definirThumb(id, arquivo) {
    const r = item(id);
    if (arquivo && !fs.existsSync(arquivo)) throw erro('Imagem não encontrada.', 'invalido');
    marcar(id, { thumb_path: arquivo || null });
    // vídeo já enviado: a thumb nova é aplicada agora
    if (r.video_id && r.status === 'pronto' && arquivo) return aplicarThumb(linha(id)).then(() => publico(linha(id)));
    return Promise.resolve(publico(linha(id)));
  }

  function exigirConexao(r) {
    if (!r.connection_id) throw erro('Escolha o canal de destino.', 'invalido');
    const c = db.prepare('SELECT * FROM connections WHERE id = ?').get(r.connection_id);
    if (!c) throw erro('O canal escolhido não está mais conectado.', 'invalido');
    if (c.status !== 'ok') throw erro(`O acesso ao canal "${c.title}" expirou. Reconecte em Conexões.`, 'invalid_grant');
    if (!String(c.scopes).split(' ').includes(ESCOPOS.upload))
      throw erro(`Falta a permissão de upload no canal "${c.title}".`, 'insufficientPermissions', { permissao: 'upload', conexaoId: c.id });
    return c;
  }
  /** confere tudo e põe na fila (começa a enviar sozinho) */
  function enfileirar(id) {
    const r = item(id);
    if (!['rascunho', 'pausado', 'erro'].includes(r.status)) return publico(r);
    if (!fs.existsSync(r.file_path)) throw erro('O arquivo não existe mais: ' + r.file_path, 'invalido');
    exigirConexao(r);
    if (!r.session_uri) montarRecurso(JSON.parse(r.metadata_json), agora());
    marcar(id, { status: 'na-fila', error: null });
    trabalhar();
    return publico(linha(id));
  }
  function pausar(id) {
    const r = item(id);
    if (atual?.id === id) { pausas.add(id); atual.controle.abort(); }
    else if (r.status === 'na-fila') marcar(id, { status: r.session_uri || r.video_id ? 'pausado' : 'rascunho' });
    return publico(linha(id));
  }
  async function remover(id) {
    item(id);
    if (atual?.id === id) { pausas.add(id); atual.controle.abort(); while (atual?.id === id) await dormir(50); }
    db.prepare('DELETE FROM upload_queue WHERE id = ?').run(id);
    return true;
  }

  /* ---------- HTTP com o Google ---------- */
  async function token(r) { return servico.tokenDe(r.connection_id, 'upload'); }
  /** faz a requisição; 5xx/rede = espera e tenta de novo (até 6×); 401 = renova o token 1×; o resto sobe como erro */
  async function comRetry(r, fazer, sinal) {
    let renovou = false;
    for (let i = 0; ; i++) {
      let resp;
      try { resp = await fazer(await token(r)); }
      catch (e) {
        if (sinal?.aborted || e.name === 'AbortError') throw erro('pausado', 'pausado');
        if (e.codigo) throw e; // erro do servico (token expirou etc.)
        if (i + 1 >= TENTATIVAS) throw erro('Sem conexão com o Google (tentei ' + TENTATIVAS + ' vezes). O envio continua de onde parou quando você clicar em Retomar.', 'rede');
        await dormir(1000 * 2 ** i); continue;
      }
      if (resp.status === 401 && !renovou) { renovou = true; servico.invalidarToken?.(r.connection_id); continue; }
      if (resp.status >= 500 && resp.status < 600) {
        if (i + 1 >= TENTATIVAS) throw erro(`O YouTube está com problema (erro ${resp.status}). Clique em Retomar mais tarde: o envio continua de onde parou.`, 'backendError');
        await dormir(1000 * 2 ** i); continue;
      }
      return resp;
    }
  }
  async function falhaDoGoogle(resp) {
    let corpo = {};
    try { corpo = await resp.json(); } catch {}
    const motivo = motivoDoErro(resp.status, corpo);
    if (motivo === 'quotaExceeded' || motivo === 'dailyLimitExceeded') cota.marcarEsgotada();
    return erro(mensagemDoErro(motivo, corpo), motivo, { status: resp.status });
  }
  async function criarSessao(r, recurso, tamanho, sinal) {
    const url = UPLOAD_URL + '?uploadType=resumable&part=snippet,status&notifySubscribers=true';
    const resp = await comRetry(r, (tk) => f(url, { method: 'POST', signal: sinal, headers: {
      Authorization: 'Bearer ' + tk, 'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': String(tamanho), 'X-Upload-Content-Type': tipoVideo(r.file_path) }, body: JSON.stringify(recurso) }), sinal);
    if (!resp.ok) throw await falhaDoGoogle(resp);
    const local = resp.headers.get('location');
    if (!local) throw erro('O YouTube não devolveu o endereço do envio.', 'backendError');
    cota.registrar('videos.insert', r.connection_id);
    return local;
  }
  /** pergunta ao Google até onde chegou. → { offset } ou { video } (já terminou) ou erro 'sessaoExpirada' */
  async function consultar(r, tamanho, sinal) {
    const resp = await comRetry(r, (tk) => f(r.session_uri, { method: 'PUT', signal: sinal, headers: { Authorization: 'Bearer ' + tk, 'Content-Length': '0', 'Content-Range': `bytes */${tamanho}` } }), sinal);
    if (resp.status === 308) return { offset: proximoByte(resp.headers.get('range')) };
    if (resp.status === 200 || resp.status === 201) return { video: await resp.json() };
    if (resp.status === 404 || resp.status === 410) throw erro('A sessão de envio expirou (o Google guarda por ~1 semana). Clique em "Enviar de novo" (gasta 1.600 créditos outra vez).', 'sessaoExpirada');
    throw await falhaDoGoogle(resp);
  }
  async function enviarArquivo(r, tamanho, offset, sinal) {
    const fh = await fsp.open(r.file_path, 'r');
    try {
      for (;;) {
        if (pausas.has(r.id)) throw erro('pausado', 'pausado');
        const n = Math.min(PEDACO, tamanho - offset);
        const buf = Buffer.alloc(n);
        if (n) await fh.read(buf, 0, n, offset);
        const resp = await comRetry(r, (tk) => f(r.session_uri, { method: 'PUT', signal: sinal, headers: {
          Authorization: 'Bearer ' + tk, 'Content-Length': String(n), 'Content-Range': n ? `bytes ${offset}-${offset + n - 1}/${tamanho}` : `bytes */${tamanho}` }, body: buf }), sinal)
          .catch(async (e) => {
            if (e.codigo !== 'rede' && e.codigo !== 'backendError') throw e;
            // depois de várias falhas, confere com o Google onde parou (para o Retomar seguir dali)
            try { const c = await consultar(r, tamanho); if (c.offset !== undefined) marcar(r.id, { bytes_sent: c.offset }); } catch {}
            throw e;
          });
        if (resp.status === 308) { offset = proximoByte(resp.headers.get('range')); marcar(r.id, { bytes_sent: offset }); continue; }
        if (resp.status === 200 || resp.status === 201) return resp.json();
        if (resp.status === 404 || resp.status === 410) throw erro('A sessão de envio expirou. Clique em "Enviar de novo" (gasta 1.600 créditos outra vez).', 'sessaoExpirada');
        throw await falhaDoGoogle(resp);
      }
    } finally { await fh.close(); }
  }

  /** thumb > 2 MB ou fora de JPG/PNG: converte com o ffmpeg para JPG 1280 px */
  async function prepararThumb(arq, id) {
    const ext = path.extname(arq).toLowerCase();
    const tam = fs.statSync(arq).size;
    if (['.jpg', '.jpeg', '.png'].includes(ext) && tam <= THUMB_MAX) return { arquivo: arq, tipo: ext === '.png' ? 'image/png' : 'image/jpeg' };
    if (!ffmpeg) throw erro('A thumbnail tem mais de 2 MB (ou não é JPG/PNG). Diminua a imagem.', 'invalido');
    const pasta = path.join(pastaDados(), 'thumbs'); fs.mkdirSync(pasta, { recursive: true });
    for (const q of [3, 6, 10]) {
      const saida = path.join(pasta, `${id}-q${q}.jpg`);
      await new Promise((ok, falha) => execFile(ffmpeg(), ['-y', '-v', 'error', '-i', arq, '-vf', "scale='min(1280,iw)':-2", '-frames:v', '1', '-q:v', String(q), saida], { windowsHide: true }, (e) => (e ? falha(e) : ok())));
      if (fs.statSync(saida).size <= THUMB_MAX) return { arquivo: saida, tipo: 'image/jpeg', convertida: true };
    }
    throw erro('Não consegui deixar a thumbnail com menos de 2 MB.', 'invalido');
  }
  async function aplicarThumb(r) {
    try {
      cota.garantir('thumbnails.set');
      const t = await prepararThumb(r.thumb_path, r.id);
      const corpo = await fsp.readFile(t.arquivo);
      const resp = await comRetry(r, (tk) => f(THUMB_URL + '?videoId=' + encodeURIComponent(r.video_id) + '&uploadType=media', { method: 'POST', headers: { Authorization: 'Bearer ' + tk, 'Content-Type': t.tipo, 'Content-Length': String(corpo.length) }, body: corpo }));
      if (!resp.ok) {
        const e = await falhaDoGoogle(resp);
        cota.registrar('thumbnails.set', r.connection_id);
        if (e.status === 403) throw erro('O YouTube não deixou trocar a thumbnail: thumb personalizada exige o canal verificado por telefone (youtube.com/verify).', e.codigo);
        throw e;
      }
      cota.registrar('thumbnails.set', r.connection_id);
      marcar(r.id, { warning: null });
      return true;
    } catch (e) { marcar(r.id, { warning: 'Thumbnail não aplicada: ' + e.message }); return false; }
  }

  async function processar(r) {
    const controle = new AbortController();
    atual = { id: r.id, controle };
    marcar(r.id, { status: 'enviando', error: null });
    try {
      exigirConexao(r);
      let video = null;
      if (!r.video_id) {
        if (!fs.existsSync(r.file_path)) throw erro('O arquivo não existe mais: ' + r.file_path, 'invalido');
        const tamanho = fs.statSync(r.file_path).size;
        let offset = 0;
        if (r.session_uri && r.file_size !== tamanho) { marcar(r.id, { session_uri: null }); r.session_uri = null; } // arquivo mudou
        if (!r.session_uri) {
          const recurso = montarRecurso(JSON.parse(r.metadata_json), agora());
          cota.garantirVarios(['videos.insert', ...(r.thumb_path ? ['thumbnails.set'] : [])], 'videos.insert');
          r.session_uri = await criarSessao(r, recurso, tamanho, controle.signal);
          marcar(r.id, { session_uri: r.session_uri, file_size: tamanho, bytes_sent: 0 });
        } else {
          const c = await consultar(r, tamanho, controle.signal);
          if (c.video) video = c.video; else offset = c.offset;
          marcar(r.id, { bytes_sent: offset });
        }
        if (!video) video = await enviarArquivo(r, tamanho, offset, controle.signal);
        marcar(r.id, { video_id: video.id, bytes_sent: tamanho });
        r.video_id = video.id;
        log(`YouTube: vídeo enviado (${r.id} → ${video.id})`);
      }
      if (r.thumb_path) { marcar(r.id, { status: 'thumb' }); await aplicarThumb(linha(r.id)); }
      marcar(r.id, { status: 'pronto', session_uri: null });
    } catch (e) {
      if (e.codigo === 'pausado') marcar(r.id, { status: 'pausado' });
      else {
        const campos = { status: 'erro', error: e.message };
        if (e.codigo === 'sessaoExpirada') Object.assign(campos, { session_uri: null, bytes_sent: 0 });
        marcar(r.id, campos);
        log(`YouTube: envio ${r.id} parou (${e.codigo || 'erro'})`);
      }
    } finally { pausas.delete(r.id); atual = null; }
  }
  /** um envio por vez, na ordem da fila */
  // (se já está rodando, devolve a mesma promessa: quem chamar espera a fila esvaziar)
  function trabalhar() {
    if (rodando) return rodando;
    rodando = (async () => {
      for (;;) {
        const r = db.prepare("SELECT * FROM upload_queue WHERE status = 'na-fila' ORDER BY created_at, rowid LIMIT 1").get();
        if (!r) break;
        await processar(r);
      }
    })().finally(() => { rodando = null; });
    return rodando;
  }
  /** ao abrir o app: o que estava enviando quando fechou volta para a fila e continua de onde parou */
  function iniciar() {
    db.prepare("UPDATE upload_queue SET status = 'na-fila' WHERE status IN ('enviando', 'thumb')").run();
    return trabalhar();
  }
  /** contexto para o Claude sugerir título/descrição (roteiro/legenda do projeto, se o vídeo veio de Meus vídeos) */
  function contexto(id) {
    const r = item(id);
    const meta = JSON.parse(r.metadata_json || '{}');
    const ctx = { titulo: meta.titulo, descricao: meta.descricao, tags: meta.tags, arquivo: path.basename(r.file_path), formato: meta.orientacao === 'horizontal' ? 'vídeo longo (16:9)' : meta.orientacao === 'vertical' ? 'YouTube Shorts (vertical)' : '' };
    if (meta.projeto) {
      const ler = (n) => { try { return fs.readFileSync(path.join(meta.projeto, n), 'utf8'); } catch { return ''; } };
      const fala = ler('legenda.srt').split(/\r?\n/).filter((l) => l && !/^\d+$/.test(l) && !/-->/.test(l)).join(' ');
      ctx.roteiro = [ler('roteiro.txt'), fala ? 'Fala do vídeo: ' + fala : ''].filter(Boolean).join('\n');
    }
    return ctx;
  }

  return { listar, adicionar, atualizar, definirThumb, enfileirar, pausar, remover, trabalhar, iniciar, contexto, linha: (id) => linha(id), publico };
}
