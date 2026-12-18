// Módulo YouTube — aba LIVES: só transmissões ao vivo, ordenadas pelas mais assistidas. Só precisa da API key.
// search.list(type=video, eventType=live|completed|upcoming, order=viewCount) = 100 créditos
//   (com eventType=live o YouTube ordena por quem tem MAIS GENTE ASSISTINDO AGORA)
// + videos.list(liveStreamingDetails, statistics) em lote de 50 (1) + channels.list em lote de 50 (1) ≈ 102 créditos.
// Cache: ao vivo 10 min (o número de espectadores muda rápido) · programadas 1 h · encerradas 6 h.
import crypto from 'node:crypto';
import { duracaoSegundos } from './ideias.mjs';

export const TIPOS = { agora: 'live', encerradas: 'completed', programadas: 'upcoming' };
export const CACHE_MIN = { agora: 10, programadas: 60, encerradas: 360 };
const lotes = (lista, n = 50) => Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, i * n + n));
const melhorThumb = (t = {}) => (t.maxres || t.high || t.medium || t.default || {}).url || null;

export function normalizarFiltrosLive(d = {}) {
  const f = {
    q: String(d.q || '').replace(/\s+/g, ' ').trim().slice(0, 200),
    tipo: TIPOS[d.tipo] ? d.tipo : 'agora',
    idioma: /^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(d.idioma || '') ? d.idioma : '',
    regiao: /^[A-Z]{2}$/.test(d.regiao || '') ? d.regiao : '',
  };
  const chave = 'live:' + crypto.createHash('sha256').update(JSON.stringify({ ...f, q: f.q.toLowerCase() })).digest('hex');
  return { filtros: f, chave };
}
export function parametrosLive(f) {
  const p = { part: 'snippet', type: 'video', eventType: TIPOS[f.tipo], maxResults: 50, q: f.q, order: f.tipo === 'programadas' ? 'date' : 'viewCount' };
  if (f.idioma) p.relevanceLanguage = f.idioma;
  if (f.regiao) p.regionCode = f.regiao;
  return p;
}
/** vídeo (com liveStreamingDetails) + canal → card */
export function cardLive(v, canal) {
  const st = v.statistics || {}, ld = v.liveStreamingDetails || {}, cs = canal?.statistics || {};
  const assistindo = ld.concurrentViewers !== undefined ? Number(ld.concurrentViewers) : null;
  const inicio = ld.actualStartTime || null, fim = ld.actualEndTime || null;
  return {
    id: v.id, titulo: v.snippet?.title || '', canalId: v.snippet?.channelId, canal: v.snippet?.channelTitle || '',
    avatarCanal: canal?.snippet?.thumbnails?.default?.url || null,
    inscritos: canal ? (cs.hiddenSubscriberCount ? null : Number(cs.subscriberCount || 0)) : null,
    thumb: melhorThumb(v.snippet?.thumbnails),
    estado: v.snippet?.liveBroadcastContent === 'live' && !fim ? 'ao-vivo' : fim ? 'encerrada' : 'programada',
    assistindo, views: st.viewCount !== undefined ? Number(st.viewCount) : null, curtidas: st.likeCount !== undefined ? Number(st.likeCount) : null,
    iniciouEm: inicio, terminouEm: fim, programadaPara: ld.scheduledStartTime || null,
    duracaoS: fim && inicio ? Math.round((new Date(fim) - new Date(inicio)) / 1000) : duracaoSegundos(v.contentDetails?.duration),
    idioma: v.snippet?.defaultAudioLanguage || v.snippet?.defaultLanguage || null,
  };
}
/** ao vivo: mais gente assistindo agora · encerradas: mais views · programadas: as que começam antes */
export function ordenarLives(itens, tipo) {
  const n = (x) => (x === null || x === undefined ? -1 : x);
  if (tipo === 'agora') return itens.sort((a, b) => n(b.assistindo) - n(a.assistindo) || n(b.views) - n(a.views));
  if (tipo === 'programadas') return itens.sort((a, b) => String(a.programadaPara || '9').localeCompare(String(b.programadaPara || '9')));
  return itens.sort((a, b) => n(b.views) - n(a.views));
}

export function criarLives({ db, servico, cota, agora = () => Date.now() }) {
  async function buscar(d = {}) {
    const { filtros, chave } = normalizarFiltrosLive(d);
    if (!filtros.q) throw new Error('Escreva o que quer buscar (ex.: gta 6).');
    if (!d.forcar) {
      const c = db.prepare('SELECT * FROM search_cache WHERE hash = ?').get(chave);
      if (c && agora() - new Date(c.created_at).getTime() < CACHE_MIN[filtros.tipo] * 60_000)
        return { ...JSON.parse(c.result_json), doCache: true, buscadoEm: c.created_at, creditos: 0, valeMin: CACHE_MIN[filtros.tipo] };
    }
    cota.garantirVarios(['search.list', 'videos.list', 'channels.list'], 'busca');
    const antes = cota.usadoHoje();
    const r = await servico.chamarComChave('search.list', parametrosLive(filtros));
    const ids = [...new Set((r.items || []).map((i) => i.id?.videoId).filter(Boolean))];
    const videos = [];
    for (const lote of lotes(ids)) {
      const v = await servico.chamarComChave('videos.list', { part: 'snippet,statistics,liveStreamingDetails,contentDetails', id: lote.join(','), maxResults: 50 });
      videos.push(...(v.items || []));
    }
    const canais = new Map();
    for (const lote of lotes([...new Set(videos.map((v) => v.snippet?.channelId).filter(Boolean))])) {
      const c = await servico.chamarComChave('channels.list', { part: 'snippet,statistics', id: lote.join(','), maxResults: 50 });
      for (const x of c.items || []) canais.set(x.id, x);
    }
    let itens = videos.map((v) => cardLive(v, canais.get(v.snippet?.channelId)));
    // o search.list às vezes devolve uma live que já acabou: em "ao vivo agora" só fica quem está no ar
    if (filtros.tipo === 'agora') itens = itens.filter((i) => i.estado === 'ao-vivo');
    ordenarLives(itens, filtros.tipo);
    const resultado = { filtros, itens, encontrados: ids.length, totalAoVivo: filtros.tipo === 'agora' ? itens.reduce((s, i) => s + (i.assistindo || 0), 0) : null };
    const t = new Date(agora()).toISOString();
    db.prepare('INSERT INTO search_cache(hash, query_json, result_json, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(hash) DO UPDATE SET query_json = excluded.query_json, result_json = excluded.result_json, created_at = excluded.created_at')
      .run(chave, JSON.stringify({ ...filtros, live: true }), JSON.stringify(resultado), t);
    return { ...resultado, doCache: false, buscadoEm: t, creditos: cota.usadoHoje() - antes, valeMin: CACHE_MIN[filtros.tipo] };
  }
  return { buscar };
}
