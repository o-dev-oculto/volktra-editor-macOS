// =====================================================================================
// VolktraEditor — BANCO DE MÍDIA LIVRE (fotos e vídeos sem direitos autorais, por API oficial)
// Busca em bancos de mídia livre e baixa para materiais\ do vídeo, com o crédito do autor em materiais\creditos.txt.
//   Pexels e Pixabay: precisam de uma chave GRÁTIS do próprio usuário (cadastrada na tela Banco de mídia, guardada no Chaveiro do macOS)
//   Openverse e Wikimedia Commons: sem chave (só fotos; licenças Creative Commons — o crédito vai junto)
// Nada de IA: só busca em bancos de imagens/vídeos reais. Só o texto buscado vai para o banco (nada do usuário).
//
// Uso (na pasta principal do VolktraEditor):
//   node motor\midia.mjs --buscar "praia ao pôr do sol" [--tipo foto|video] [--orientacao vertical|horizontal|qualquer]
//                        [--bancos pexels,pixabay,openverse,wikimedia] [--qtd 8]      → lista numerada dos resultados
//   node motor\midia.mjs --pasta video-X --buscar "..." --baixar 1,3                  → baixa esses números para materiais\
//   node motor\midia.mjs --pasta video-X --buscar "..." --baixar auto [--qtd 2]       → baixa os N primeiros (melhores)
//   node motor\midia.mjs --bancos                                                     → quais bancos estão ligados
// Saída para máquina: uma linha "MIDIA {json}" por arquivo baixado ({ arquivo, banco, autor, licenca, pagina }).
// =====================================================================================
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PASTA_APP } from './plataforma.mjs';

const AGENTE = 'VolktraEditor/1.0 (editor de video local)';
export const BANCOS = {
  pexels: { nome: 'Pexels', chave: true, tipos: ['foto', 'video'], site: 'https://www.pexels.com/api/', licenca: 'Licença Pexels (uso livre, inclusive comercial)',
    comoPegar: 'Entre em pexels.com/api, crie a conta grátis e clique em "Your API Key". Copie a chave e cole aqui.' },
  pixabay: { nome: 'Pixabay', chave: true, tipos: ['foto', 'video'], site: 'https://pixabay.com/api/docs/', licenca: 'Licença de conteúdo Pixabay (uso livre, inclusive comercial)',
    comoPegar: 'Crie a conta grátis em pixabay.com, abra pixabay.com/api/docs e copie a chave que aparece em "Parameters → key".' },
  openverse: { nome: 'Openverse', chave: false, tipos: ['foto'], site: 'https://openverse.org', licenca: 'Creative Commons (veja o crédito)' },
  wikimedia: { nome: 'Wikimedia Commons', chave: false, tipos: ['foto'], site: 'https://commons.wikimedia.org', licenca: 'Licença livre (veja o crédito)' },
};

// ---------- chaves (Chaveiro do macOS: o mesmo cofre da área YouTube (Chaveiro do macOS), outro arquivo) ----------
const pastaMidia = () => { const p = process.env.VOLKTRA_MIDIA_DADOS || path.join(PASTA_APP, 'midia'); fs.mkdirSync(p, { recursive: true }); return p; };
let cofre = null;
async function oCofre() {
  if (cofre) return cofre;
  const { criarCofre } = await import(pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'interface', 'youtube', 'cofre.mjs')).href);
  return (cofre = criarCofre({ arquivo: path.join(pastaMidia(), 'cofre.dat'), area: 'Banco de mídia', entropia: 'VolktraEditor-Midia-v1' }));
}
export async function lerChaves() { const c = await oCofre(); const r = {}; for (const [id, b] of Object.entries(BANCOS)) if (b.chave) r[id] = await c.ler('chave-' + id); return r; }
export async function gravarChave(banco, chave) { if (!BANCOS[banco]?.chave) throw new Error('Esse banco não usa chave.'); await (await oCofre()).gravar('chave-' + banco, String(chave).trim()); }
export async function apagarChave(banco) { await (await oCofre()).apagar('chave-' + banco); }

// ---------- HTTP ----------
async function pegarJson(url, headers = {}) {
  const r = await fetch(url, { headers: { 'User-Agent': AGENTE, Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(20000) });
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error('chave recusada'), { chave: true });
  if (r.status === 400) { const t = await r.text().catch(() => ''); if (/key/i.test(t)) throw Object.assign(new Error('chave recusada'), { chave: true }); throw new Error('busca recusada pelo banco'); } // Pixabay: "[ERROR 400] Invalid or missing API key"
  if (r.status === 429) throw new Error('muitas buscas seguidas (espere um pouco)');
  if (!r.ok) throw new Error(`o banco respondeu ${r.status}`);
  return r.json();
}
// cache de 24 h por busca (o Pixabay pede isso; vale para todos)
function cache(chave, ler) {
  const dir = path.join(pastaMidia(), 'cache'); fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, crypto.createHash('md5').update(chave).digest('hex') + '.json');
  try { const st = fs.statSync(f); if (Date.now() - st.mtimeMs < 24 * 3600e3) return Promise.resolve(JSON.parse(fs.readFileSync(f, 'utf8'))); } catch { }
  return ler().then((d) => { try { fs.writeFileSync(f, JSON.stringify(d)); } catch { } return d; });
}
const semHtml = (s) => String(s || '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;|&#39;/g, "'").replace(/\s+/g, ' ').trim();

// escolhe o arquivo de vídeo mais perto de 1080 no lado menor (sem baixar 4K à toa)
function melhorVideo(arqs) {
  const ok = arqs.filter((a) => a.url && a.w && a.h);
  if (!ok.length) return null;
  const lado = (a) => Math.min(a.w, a.h);
  const bons = ok.filter((a) => lado(a) >= 1000).sort((a, b) => lado(a) - lado(b));
  return bons[0] || ok.sort((a, b) => lado(b) - lado(a))[0];
}

// ---------- cada banco → lista no mesmo formato ----------
// { id, banco, tipo, previa, url, largura, altura, duracao, autor, autorUrl, pagina, licenca, ext }
const BUSCAR = {
  async pexels({ texto, tipo, orientacao, qtd }, chave) {
    const ori = orientacao === 'vertical' ? '&orientation=portrait' : orientacao === 'horizontal' ? '&orientation=landscape' : '';
    const base = tipo === 'video' ? 'https://api.pexels.com/videos/search' : 'https://api.pexels.com/v1/search';
    const d = await pegarJson(`${base}?query=${encodeURIComponent(texto)}&per_page=${qtd}&locale=pt-BR${ori}`, { Authorization: chave });
    if (tipo === 'video') return (d.videos || []).map((v) => {
      const f = melhorVideo((v.video_files || []).filter((x) => /mp4/.test(x.file_type || 'mp4')).map((x) => ({ url: x.link, w: x.width, h: x.height })));
      return f && { id: String(v.id), banco: 'pexels', tipo: 'video', previa: v.image, url: f.url, largura: f.w, altura: f.h, duracao: v.duration, autor: v.user?.name || '', autorUrl: v.user?.url || '', pagina: v.url, licenca: BANCOS.pexels.licenca, ext: 'mp4' };
    }).filter(Boolean);
    return (d.photos || []).map((p) => ({ id: String(p.id), banco: 'pexels', tipo: 'foto', previa: p.src?.medium, url: p.src?.large2x || p.src?.original, largura: p.width, altura: p.height,
      autor: p.photographer || '', autorUrl: p.photographer_url || '', pagina: p.url, licenca: BANCOS.pexels.licenca, ext: 'jpg', descricao: p.alt || '' }));
  },
  async pixabay({ texto, tipo, orientacao, qtd }, chave) {
    const ori = orientacao === 'vertical' ? '&orientation=vertical' : orientacao === 'horizontal' ? '&orientation=horizontal' : '';
    const n = Math.max(3, Math.min(200, qtd));
    if (tipo === 'video') {
      const d = await pegarJson(`https://pixabay.com/api/videos/?key=${encodeURIComponent(chave)}&q=${encodeURIComponent(texto)}&per_page=${n}&lang=pt&safesearch=true`);
      return (d.hits || []).map((v) => {
        const f = melhorVideo(['large', 'medium', 'small'].map((k) => v.videos?.[k]).filter(Boolean).map((x) => ({ url: x.url, w: x.width, h: x.height })));
        if (!f) return null;
        if (orientacao === 'vertical' && f.w > f.h) return null; if (orientacao === 'horizontal' && f.h > f.w) return null; // a busca de vídeo do Pixabay não filtra
        return { id: String(v.id), banco: 'pixabay', tipo: 'video', previa: v.videos?.medium?.thumbnail || v.videos?.small?.thumbnail || '', url: f.url, largura: f.w, altura: f.h, duracao: v.duration,
          autor: v.user || '', autorUrl: v.user_id ? `https://pixabay.com/users/${v.user}-${v.user_id}/` : '', pagina: v.pageURL, licenca: BANCOS.pixabay.licenca, ext: 'mp4' };
      }).filter(Boolean);
    }
    const d = await pegarJson(`https://pixabay.com/api/?key=${encodeURIComponent(chave)}&q=${encodeURIComponent(texto)}&image_type=photo&per_page=${n}&lang=pt&safesearch=true${ori}`);
    return (d.hits || []).map((p) => ({ id: String(p.id), banco: 'pixabay', tipo: 'foto', previa: p.webformatURL, url: p.largeImageURL, largura: p.imageWidth, altura: p.imageHeight,
      autor: p.user || '', autorUrl: p.user_id ? `https://pixabay.com/users/${p.user}-${p.user_id}/` : '', pagina: p.pageURL, licenca: BANCOS.pixabay.licenca, ext: 'jpg', descricao: p.tags || '' }));
  },
  async openverse({ texto, orientacao, qtd }) {
    // só licenças que deixam usar em vídeo monetizado e modificar (recortar): CC0, PDM, BY, BY-SA
    const ar = orientacao === 'vertical' ? '&aspect_ratio=tall' : orientacao === 'horizontal' ? '&aspect_ratio=wide' : '';
    const d = await pegarJson(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(texto)}&license_type=commercial,modification&page_size=${Math.min(20, qtd)}&mature=false${ar}`);
    return (d.results || []).filter((p) => p.url).map((p) => ({ id: String(p.id), banco: 'openverse', tipo: 'foto', previa: p.thumbnail || p.url, url: p.url, largura: p.width, altura: p.height,
      autor: p.creator || '', autorUrl: p.creator_url || '', pagina: p.foreign_landing_url || '', licenca: `${String(p.license || '').toUpperCase()} ${p.license_version || ''}`.trim(),
      credito: semHtml(p.attribution), ext: (String(p.filetype || '').replace('jpeg', 'jpg') || path.extname(new URL(p.url).pathname).slice(1) || 'jpg').toLowerCase(), descricao: p.title || '' }));
  },
  async wikimedia({ texto, orientacao, qtd }) {
    const u = `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=${Math.min(30, qtd * 2)}&gsrsearch=${encodeURIComponent(texto + ' filetype:bitmap')}`
      + '&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1920';
    const d = await pegarJson(u);
    if (d.error) throw new Error(/busy/i.test(d.error.code || '') ? 'a busca deles está ocupada agora (tente de novo daqui a pouco)' : String(d.error.info || 'erro').slice(0, 120));
    let lista = Object.values(d.query?.pages || {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((p) => {
      const ii = p.imageinfo?.[0]; if (!ii || !/^image\/(jpeg|png|webp)/.test(ii.mime)) return null;
      const md = ii.extmetadata || {};
      return { id: String(p.pageid), banco: 'wikimedia', tipo: 'foto', previa: ii.thumburl || ii.url, url: ii.thumburl || ii.url, largura: ii.thumbwidth || ii.width, altura: ii.thumbheight || ii.height,
        autor: semHtml(md.Artist?.value), autorUrl: '', pagina: ii.descriptionurl, licenca: semHtml(md.LicenseShortName?.value) || 'licença livre',
        ext: ii.mime === 'image/png' ? 'png' : ii.mime === 'image/webp' ? 'webp' : 'jpg', descricao: semHtml(md.ImageDescription?.value).slice(0, 120) || p.title };
    }).filter(Boolean);
    if (orientacao === 'vertical') lista = lista.filter((x) => x.altura >= x.largura * 0.9);
    if (orientacao === 'horizontal') lista = lista.filter((x) => x.largura >= x.altura * 0.9);
    return lista.slice(0, qtd);
  },
};

/** busca em vários bancos ao mesmo tempo; intercala os resultados (1º de cada banco, 2º de cada...). avisos = bancos que falharam */
export async function buscar({ texto, tipo = 'foto', orientacao = 'qualquer', bancos = null, qtd = 12 } = {}) {
  texto = String(texto || '').trim().slice(0, 100);
  if (!texto) throw new Error('Escreva o que quer buscar.');
  const chaves = await lerChaves().catch(() => ({}));
  const usar = (bancos || Object.keys(BANCOS)).filter((b) => BANCOS[b] && BANCOS[b].tipos.includes(tipo) && (!BANCOS[b].chave || chaves[b]));
  const avisos = [];
  if (!usar.length) return { itens: [], avisos: [tipo === 'video' ? 'Vídeos só vêm do Pexels e do Pixabay: cadastre a chave grátis de um deles.' : 'Nenhum banco ligado.'], bancos: [] };
  const listas = await Promise.all(usar.map((b) => cache(JSON.stringify([b, texto.toLowerCase(), tipo, orientacao, qtd]), () => BUSCAR[b]({ texto, tipo, orientacao, qtd }, chaves[b]))
    .catch((e) => { avisos.push(`${BANCOS[b].nome}: ${e.chave ? 'a chave foi recusada (confira na tela Banco de mídia)' : e.message}`); return []; })));
  const itens = [];
  for (let k = 0; k < Math.max(0, ...listas.map((l) => l.length)); k++) for (const l of listas) if (l[k]) itens.push(l[k]);
  return { itens, avisos, bancos: usar };
}
export async function testarChave(banco, chave) {
  try { await BUSCAR[banco]({ texto: 'nature', tipo: 'foto', orientacao: 'qualquer', qtd: 3 }, chave); return { ok: true }; }
  catch (e) { return { ok: false, erro: e.chave ? 'A chave foi recusada: confira se copiou inteira.' : e.message }; }
}

/** baixa um resultado para <pasta>\materiais\ e anota o crédito; devolve o caminho relativo ("materiais/pexels-123.jpg") */
export async function baixar(item, pasta) {
  if (!item?.url || !BANCOS[item.banco]) throw new Error('Resultado inválido.');
  const u = new URL(item.url);
  if (u.protocol !== 'https:') throw new Error('Endereço inválido.');
  const ext = (String(item.ext || '').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'jpg').slice(0, 5);
  const nome = `${item.banco}-${String(item.id).replace(/[^\w-]/g, '').slice(0, 40)}.${ext}`;
  const dir = path.join(pasta, 'materiais'); fs.mkdirSync(dir, { recursive: true });
  const arq = path.join(dir, nome), rel = 'materiais/' + nome;
  if (!fs.existsSync(arq)) {
    const r = await fetch(u, { headers: { 'User-Agent': AGENTE }, signal: AbortSignal.timeout(180000) });
    if (!r.ok) throw new Error(`não consegui baixar (${r.status})`);
    const tam = +r.headers.get('content-length') || 0;
    if (tam > 400 * 1024 * 1024) throw new Error('arquivo grande demais (mais de 400 MB)');
    const buf = Buffer.from(await r.arrayBuffer());
    fs.writeFileSync(arq + '.parcial', buf); fs.renameSync(arq + '.parcial', arq);
  }
  // crédito (um por arquivo; não repete)
  const cred = path.join(dir, 'creditos.txt'), linha = `${nome} — ${item.credito || `${item.tipo === 'video' ? 'Vídeo' : 'Foto'} de ${item.autor || 'autor desconhecido'} (${BANCOS[item.banco].nome})`} · ${item.licenca} · ${item.pagina || ''}`.trim();
  const atual = fs.existsSync(cred) ? fs.readFileSync(cred, 'utf8') : '# Créditos das imagens e vídeos baixados dos bancos de mídia livre (coloque na descrição do vídeo quando a licença pedir)\n';
  if (!atual.includes(nome + ' —')) fs.writeFileSync(cred, atual + linha + '\n');
  return { arquivo: rel, banco: item.banco, autor: item.autor, licenca: item.licenca, pagina: item.pagina };
}

// ---------- linha de comando ----------
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
  const tem = (n) => process.argv.includes('--' + n);
  try {
    if (tem('bancos') && !arg('buscar')) {
      const ch = await lerChaves().catch(() => ({}));
      for (const [id, b] of Object.entries(BANCOS)) console.log(`${id.padEnd(10)} ${b.nome.padEnd(18)} ${b.chave ? (ch[id] ? 'ligado (chave cadastrada)' : 'DESLIGADO — falta a chave grátis (tela Banco de mídia)') : 'ligado (sem chave)'} · ${b.tipos.join(' e ')}`);
      process.exit(0);
    }
    const texto = arg('buscar');
    if (!texto) { console.log('Uso: node motor\\midia.mjs --buscar "texto" [--tipo foto|video] [--orientacao vertical|horizontal] [--pasta video-X --baixar 1,3|auto]'); process.exit(1); }
    const tipo = arg('tipo', 'foto') === 'video' ? 'video' : 'foto';
    const qtd = Math.max(1, Math.min(30, +arg('qtd', arg('baixar') === 'auto' ? 2 : 8)));
    const { itens, avisos } = await buscar({ texto, tipo, orientacao: arg('orientacao', 'qualquer'), bancos: arg('bancos') ? arg('bancos').split(',') : null, qtd: Math.max(qtd, 6) });
    for (const a of avisos) console.log('Aviso:', a);
    if (!itens.length) { console.log('Nada encontrado. Tente outras palavras (em inglês costuma achar mais).'); process.exit(arg('baixar') ? 1 : 0); }
    if (!arg('baixar')) {
      itens.slice(0, Math.max(qtd, 12)).forEach((x, i) => console.log(`${String(i + 1).padStart(2)}. [${BANCOS[x.banco].nome}] ${x.largura}x${x.altura}${x.duracao ? ` ${x.duracao}s` : ''} · ${x.autor || '?'} · ${x.licenca}${x.descricao ? ' · ' + x.descricao.slice(0, 70) : ''}`));
      process.exit(0);
    }
    const { resolverPasta } = await import('./dependencias.mjs');
    const pasta = resolverPasta(arg('pasta', '.'));
    if (!fs.existsSync(pasta)) throw new Error('Não achei a pasta ' + pasta);
    const escolha = arg('baixar') === 'auto' ? itens.slice(0, qtd) : arg('baixar').split(',').map((n) => itens[+n - 1]).filter(Boolean);
    for (const it of escolha) { const r = await baixar(it, pasta); console.log(`Baixado: ${r.arquivo} (${BANCOS[it.banco].nome}, ${it.autor || 'autor desconhecido'})`); console.log('MIDIA ' + JSON.stringify(r)); }
  } catch (e) { console.log('Erro: ' + e.message); process.exit(1); }
}
