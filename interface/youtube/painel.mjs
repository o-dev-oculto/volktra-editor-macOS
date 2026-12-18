// Módulo YouTube — aba PAINEL: métricas dos canais conectados (YouTube Analytics API).
// reports.query(ids=channel==MINE, metrics=views,estimatedMinutesWatched,subscribersGained,subscribersLost
// [+ estimatedRevenue com o escopo de receita], dimensions=day). A Analytics API tem cota própria (não gasta os
// 10.000 da Data API); o nº de inscritos vem de channels.list (1 crédito por canal).
// Os dias ficam em analytics_daily; a sincronização roda a cada 6 h (e no botão "Atualizar").
// Os dados do Analytics chegam com 2–3 dias de atraso: o período termina no último dia que já tem dados.
import { ANALYTICS_API } from './google.mjs';
import { ESCOPOS } from './oauth.mjs';
import { diaPacifico } from './cota.mjs';
import { lerAjuste, gravarAjuste } from './armazem.mjs';

export const SYNC_HORAS = 6;
export const PERIODOS = [7, 28, 30, 90, 365];
const HISTORICO_DIAS = 740;   // 1º sync: ~2 anos (365 dias + os 365 anteriores + o atraso do YouTube)
const REFAZER_DIAS = 7;       // o YouTube revisa os últimos dias: sempre busca de novo
export const METRICAS = ['views', 'estimatedMinutesWatched', 'subscribersGained', 'subscribersLost'];

/* ---------- datas 'AAAA-MM-DD' (dias do Pacífico, como o Analytics) ---------- */
export function somarDias(dia, n) {
  const [a, m, d] = dia.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}
export function diasEntre(de, ate) {
  const t = (s) => Date.UTC(...s.split('-').map((x, i) => (i === 1 ? x - 1 : +x)));
  return Math.round((t(ate) - t(de)) / 86_400_000) + 1;
}
const valida = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s));

/** período atual + o anterior do mesmo tamanho. fim = último dia com dados */
export function montarPeriodo({ dias, de, ate }, fim) {
  if (valida(de) && valida(ate)) {
    if (de > ate) [de, ate] = [ate, de];
    const n = diasEntre(de, ate);
    return { de, ate, dias: n, personalizado: true, anterior: { de: somarDias(de, -n), ate: somarDias(de, -1) } };
  }
  const n = PERIODOS.includes(Number(dias)) ? Number(dias) : 28;
  const ini = somarDias(fim, -(n - 1));
  return { de: ini, ate: fim, dias: n, personalizado: false, anterior: { de: somarDias(ini, -n), ate: somarDias(ini, -1) } };
}
/** variação % (null quando o período anterior é zero/sem dados) */
export function variacao(atual, anterior) {
  if (atual === null || anterior === null || anterior === undefined || !anterior) return null;
  return (atual - anterior) / Math.abs(anterior);
}
/** rows do reports.query → objetos, pelo nome das colunas */
export function lerLinhas(resposta) {
  const cols = (resposta.columnHeaders || []).map((c) => c.name);
  return (resposta.rows || []).map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])));
}

/* ---------- RevenueProvider: ponto de extensão para receitas de fora do YouTube (Kiwify, Hotmart, Cakto...) ----------
   Um provedor = { id, nome, async receita({ de, ate }) → [{ date: 'AAAA-MM-DD', valor: Number, moeda: 'BRL' }] }.
   Registrar com registrarProvedorReceita(p). O painel soma por período e mostra ao lado da receita do YouTube. */
const provedores = new Map();
export function registrarProvedorReceita(p) {
  if (!p?.id || typeof p.receita !== 'function') throw new Error('Provedor de receita inválido.');
  provedores.set(p.id, p);
}
export const removerProvedorReceita = (id) => provedores.delete(id);

export function criarPainel({ db, servico, agora = () => new Date(), log = () => {} }) {
  const temEscopo = (c, perm) => String(c.scopes || '').split(' ').includes(ESCOPOS[perm]);
  const linhasConexoes = () => db.prepare('SELECT * FROM connections ORDER BY created_at').all();
  const gravarDia = db.prepare(`INSERT INTO analytics_daily(connection_id, date, views, minutes, subs_gained, subs_lost, revenue) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(connection_id, date) DO UPDATE SET views = excluded.views, minutes = excluded.minutes, subs_gained = excluded.subs_gained, subs_lost = excluded.subs_lost, revenue = excluded.revenue`);
  let sincronizando = null;

  async function consultar(c, de, ate, comReceita) {
    const metrics = [...METRICAS, ...(comReceita ? ['estimatedRevenue'] : [])].join(',');
    return servico.chamarComo(c.id, 'analytics.reports.query', { ids: 'channel==MINE', startDate: de, endDate: ate, metrics, dimensions: 'day', sort: 'day', ...(comReceita ? { currency: 'BRL' } : {}) },
      { base: ANALYTICS_API, caminho: 'reports', permissao: 'analytics' });
  }
  /** busca [de, ate] de um canal e grava os dias */
  async function baixar(c, de, ate) {
    let comReceita = temEscopo(c, 'receita') && !lerAjuste(db, 'receita_indisponivel:' + c.id);
    let r;
    try { r = await consultar(c, de, ate, comReceita); }
    catch (e) {
      // canal fora do Programa de Parcerias: o Google recusa a receita → guarda e segue sem ela
      if (!comReceita || !['forbidden', 'badRequest', 'insufficientPermissions'].includes(e.codigo)) throw e;
      gravarAjuste(db, 'receita_indisponivel:' + c.id, true);
      comReceita = false;
      r = await consultar(c, de, ate, false);
    }
    const linhas = lerLinhas(r);
    db.exec('BEGIN');
    try {
      for (const l of linhas) gravarDia.run(c.id, l.day, +l.views || 0, +l.estimatedMinutesWatched || 0, +l.subscribersGained || 0, +l.subscribersLost || 0, comReceita ? +l.estimatedRevenue || 0 : null);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return linhas.length;
  }

  /** sincroniza um canal: 1ª vez = 2 anos; depois = só os últimos dias. `desde` = garantir dados a partir dessa data */
  async function sincronizarCanal(c, { desde = null } = {}) {
    const hoje = diaPacifico(agora());
    const cob = lerAjuste(db, 'analytics_cob:' + c.id);
    const pedacos = [];
    if (!cob) pedacos.push([somarDias(hoje, -HISTORICO_DIAS), hoje]);
    else {
      pedacos.push([cob.ate && cob.ate > somarDias(hoje, -HISTORICO_DIAS) ? somarDias(cob.ate, -REFAZER_DIAS) : somarDias(hoje, -HISTORICO_DIAS), hoje]);
      if (desde && desde < cob.de) pedacos.push([desde, somarDias(cob.de, -1)]);
    }
    let n = 0;
    for (const [de, ate] of pedacos) n += await baixar(c, de, ate);
    const ultimo = db.prepare('SELECT MAX(date) d FROM analytics_daily WHERE connection_id = ?').get(c.id).d;
    const primeiroPedido = pedacos.reduce((m, p) => (p[0] < m ? p[0] : m), cob?.de || hoje);
    gravarAjuste(db, 'analytics_cob:' + c.id, { de: primeiroPedido, ate: ultimo || cob?.ate || null, em: agora().toISOString() });
    // nº de inscritos / views totais do canal (Data API, 1 crédito)
    try {
      const ch = await servico.chamarComo(c.id, 'channels.list', { part: 'statistics', mine: 'true' });
      const st = ch.items?.[0]?.statistics || {};
      gravarAjuste(db, 'painel_canal:' + c.id, { inscritos: st.hiddenSubscriberCount ? null : +st.subscriberCount || 0, viewsTotais: +st.viewCount || 0, videos: +st.videoCount || 0, em: agora().toISOString() });
    } catch (e) { log('Painel: não li os inscritos de ' + c.id + ': ' + e.message); }
    return n;
  }

  /** sincroniza todos os canais com permissão de métricas. forcar = ignora as 6 h */
  async function sincronizar({ forcar = false, desde = null } = {}) {
    if (sincronizando) return sincronizando;
    sincronizando = (async () => {
      const res = [];
      for (const c of linhasConexoes()) {
        if (c.status !== 'ok' || !temEscopo(c, 'analytics')) continue;
        const cob = lerAjuste(db, 'analytics_cob:' + c.id);
        const fresco = cob?.em && agora() - new Date(cob.em) < SYNC_HORAS * 3600_000;
        if (fresco && !forcar && !(desde && desde < cob.de)) continue;
        try { res.push({ id: c.id, dias: await sincronizarCanal(c, { desde }) }); }
        catch (e) { res.push({ id: c.id, erro: e.message, codigo: e.codigo }); gravarAjuste(db, 'analytics_erro:' + c.id, { erro: e.message, em: agora().toISOString() }); continue; }
        gravarAjuste(db, 'analytics_erro:' + c.id, null);
      }
      return res;
    })();
    try { return await sincronizando; } finally { sincronizando = null; }
  }

  function somar(id, de, ate) {
    const r = db.prepare(`SELECT COUNT(*) n, SUM(views) views, SUM(minutes) minutos, SUM(subs_gained) ganhos, SUM(subs_lost) perdidos,
      SUM(revenue) receita, COUNT(revenue) dias_receita FROM analytics_daily WHERE connection_id = ? AND date BETWEEN ? AND ?`).get(id, de, ate);
    if (!r.n) return null;
    return { views: r.views, minutos: r.minutos, ganhos: r.ganhos, perdidos: r.perdidos, inscritos: r.ganhos - r.perdidos, receita: r.dias_receita ? r.receita : null };
  }
  function serie(id, de, ate) {
    const mapa = new Map(db.prepare('SELECT date, views FROM analytics_daily WHERE connection_id = ? AND date BETWEEN ? AND ?').all(id, de, ate).map((r) => [r.date, r.views]));
    const out = [];
    for (let d = de; d <= ate; d = somarDias(d, 1)) out.push({ dia: d, views: mapa.has(d) ? mapa.get(d) : null });
    return out;
  }
  const kpis = (a, b) => Object.fromEntries(['views', 'minutos', 'inscritos', 'ganhos', 'perdidos', 'receita'].map((k) => [k, { atual: a?.[k] ?? null, anterior: b?.[k] ?? null, variacao: variacao(a?.[k] ?? null, b?.[k] ?? null) }]));
  function somaKpis(lista, campo) {
    const r = {};
    for (const k of ['views', 'minutos', 'inscritos', 'ganhos', 'perdidos', 'receita']) {
      const vals = lista.map((c) => c.kpis[k][campo]).filter((v) => v !== null);
      r[k] = vals.length ? vals.reduce((s, v) => s + v, 0) : null;
    }
    return r;
  }

  /** dados do painel. filtro = { dias } ou { de, ate } */
  async function painel(filtro = {}) {
    // intervalo personalizado mais antigo que o que já foi baixado: busca o pedaço que falta (com o período anterior)
    if (valida(filtro.de) && valida(filtro.ate)) {
      const pp = montarPeriodo(filtro, filtro.ate);
      await sincronizar({ desde: pp.anterior.de }).catch(() => {});
    }
    const conexoes = linhasConexoes();
    const comDados = conexoes.map((c) => ({ c, ultimo: db.prepare('SELECT MAX(date) d FROM analytics_daily WHERE connection_id = ?').get(c.id).d })).filter((x) => x.ultimo);
    // fim comum = o último dia que TODOS os canais já têm (o YouTube atrasa 2–3 dias)
    const fim = comDados.length ? comDados.map((x) => x.ultimo).sort()[0] : somarDias(diaPacifico(agora()), -3);
    const p = montarPeriodo(filtro, fim);
    const canais = conexoes.map((c) => {
      const info = lerAjuste(db, 'painel_canal:' + c.id) || {};
      const cob = lerAjuste(db, 'analytics_cob:' + c.id);
      const atual = somar(c.id, p.de, p.ate), anterior = somar(c.id, p.anterior.de, p.anterior.ate);
      return {
        id: c.id, titulo: c.title, avatar: c.avatar_url, canalId: c.channel_id, status: c.status,
        semPermissao: !temEscopo(c, 'analytics'), temEscopoReceita: temEscopo(c, 'receita'),
        receitaIndisponivel: !!lerAjuste(db, 'receita_indisponivel:' + c.id),
        inscritosTotal: info.inscritos ?? null, viewsTotais: info.viewsTotais ?? null, videos: info.videos ?? null,
        sincronizadoEm: cob?.em || null, dadosAte: cob?.ate || null, erro: lerAjuste(db, 'analytics_erro:' + c.id)?.erro || null,
        semDados: !atual, kpis: kpis(atual, anterior), serie: atual ? serie(c.id, p.de, p.ate) : [],
      };
    });
    const ativos = canais.filter((c) => !c.semDados);
    const serieTotal = ativos.length ? ativos[0].serie.map((d, i) => {
      const vals = ativos.map((c) => c.serie[i]?.views).filter((v) => v !== null && v !== undefined);
      return { dia: d.dia, views: vals.length ? vals.reduce((s, v) => s + v, 0) : null };
    }) : [];
    const totAtual = somaKpis(ativos, 'atual'), totAnterior = somaKpis(ativos, 'anterior');
    const externas = [];
    for (const prov of provedores.values()) {
      try {
        const soma = async (de, ate) => (await prov.receita({ de, ate })).reduce((s, x) => s + (+x.valor || 0), 0);
        const a = await soma(p.de, p.ate), b = await soma(p.anterior.de, p.anterior.ate);
        externas.push({ id: prov.id, nome: prov.nome, atual: a, anterior: b, variacao: variacao(a, b) });
      } catch (e) { externas.push({ id: prov.id, nome: prov.nome, erro: e.message }); }
    }
    const ultimaSync = canais.map((c) => c.sincronizadoEm).filter(Boolean).sort()[0] || null;
    return {
      periodo: p, canais, receitasExternas: externas,
      totais: { canais: ativos.length, inscritosTotal: canais.reduce((s, c) => s + (c.inscritosTotal || 0), 0), kpis: Object.fromEntries(Object.keys(totAtual).map((k) => [k, { atual: totAtual[k], anterior: totAnterior[k], variacao: variacao(totAtual[k], totAnterior[k]) }])), serie: serieTotal },
      sincronizadoEm: ultimaSync, proximaSync: ultimaSync ? new Date(new Date(ultimaSync).getTime() + SYNC_HORAS * 3600_000).toISOString() : null,
      sincronizando: !!sincronizando,
    };
  }

  return { sincronizar, sincronizarCanal, painel };
}
