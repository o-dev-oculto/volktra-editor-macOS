// Módulo YouTube — cota da YouTube Data API v3.
// 10.000 unidades por dia POR PROJETO do Google Cloud; zera à meia-noite do Pacífico (America/Los_Angeles).
// Cada chamada é anotada no quota_ledger. Os custos podem ser trocados (ajuste 'cota_custos') e o erro
// quotaExceeded do Google é a fonte da verdade: ao recebê-lo, o dia conta como esgotado.
import { lerAjuste, gravarAjuste } from './armazem.mjs';

export const LIMITE_PADRAO = 10_000;
export const CUSTOS_PADRAO = {
  'search.list': 100,
  'videos.list': 1, 'channels.list': 1, 'playlistItems.list': 1, 'commentThreads.list': 1,
  'videoCategories.list': 1, 'comments.list': 1,
  'videos.update': 50, 'thumbnails.set': 50, 'comments.insert': 50,
  'videos.insert': 1600,
};
// métodos que NÃO gastam a cota da Data API (Analytics tem cota própria; OAuth é grátis)
export const SEM_CUSTO = new Set(['analytics.reports.query', 'oauth.token', 'oauth.revoke']);

const FUSO = 'America/Los_Angeles';
const NOMES = { 'search.list': 'Busca', busca: 'A busca', 'videos.insert': 'Upload', 'videos.update': 'Salvar SEO', 'thumbnails.set': 'Trocar thumb', 'comments.insert': 'Responder comentário' };

/** 'AAAA-MM-DD' do dia no Pacífico para um instante */
export function diaPacifico(data = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' }).format(data);
}
// diferença (ms) entre o relógio de um fuso e o UTC naquele instante
function deslocamento(data, fuso) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: fuso, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    .formatToParts(data).filter((x) => x.type !== 'literal').map((x) => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(data.getTime() / 1000) * 1000;
}
/** instante (Date) da próxima meia-noite do Pacífico = quando a cota renova */
export function proximoReset(agora = new Date()) {
  const [a, m, d] = diaPacifico(agora).split('-').map(Number);
  const alvo = Date.UTC(a, m - 1, d + 1, 0, 0, 0); // meia-noite de amanhã "no relógio do Pacífico"
  let utc = alvo - deslocamento(new Date(alvo), FUSO);
  utc = alvo - deslocamento(new Date(utc), FUSO);   // 2ª passada acerta a virada do horário de verão
  return new Date(utc);
}

export class CotaInsuficiente extends Error {
  constructor(metodo, precisa, restam) {
    super(`${NOMES[metodo] || metodo} precisa de ${precisa.toLocaleString('pt-BR')} créditos, restam ${Math.max(0, restam).toLocaleString('pt-BR')}. A cota renova à meia-noite do Pacífico.`);
    this.codigo = 'cotaInsuficiente'; this.precisa = precisa; this.restam = restam;
  }
}

export function criarCota(db, { agora = () => new Date() } = {}) {
  const custos = () => ({ ...CUSTOS_PADRAO, ...(lerAjuste(db, 'cota_custos', {}) || {}) });
  const limite = () => Number(lerAjuste(db, 'cota_limite', LIMITE_PADRAO)) || LIMITE_PADRAO;
  const custoDe = (metodo) => (SEM_CUSTO.has(metodo) ? 0 : (custos()[metodo] ?? 1));

  function usadoHoje() {
    const dia = diaPacifico(agora());
    const soma = db.prepare('SELECT COALESCE(SUM(cost), 0) AS t FROM quota_ledger WHERE day_pt = ?').get(dia).t;
    return lerAjuste(db, 'cota_esgotada_em') === dia ? Math.max(soma, limite()) : soma;
  }
  return {
    custoDe,
    usadoHoje,
    /** bloqueia ANTES de chamar o Google se a operação não cabe no que sobrou */
    garantir(metodo, vezes = 1) {
      const precisa = custoDe(metodo) * vezes;
      if (!precisa) return;
      const restam = limite() - usadoHoje();
      if (precisa > restam) throw new CotaInsuficiente(metodo, precisa, restam);
    },
    /** operação com várias chamadas (ex.: busca = search + videos + channels): confere o total antes da 1ª */
    garantirVarios(metodos, rotulo) {
      const precisa = metodos.reduce((s, m) => s + custoDe(m), 0);
      const restam = limite() - usadoHoje();
      if (precisa > restam) throw new CotaInsuficiente(rotulo, precisa, restam);
    },
    registrar(metodo, conexaoId = null) {
      const custo = custoDe(metodo);
      if (!custo) return;
      const t = agora();
      db.prepare('INSERT INTO quota_ledger(method, cost, connection_id, at_utc, day_pt) VALUES (?, ?, ?, ?, ?)')
        .run(metodo, custo, conexaoId, t.toISOString(), diaPacifico(t));
    },
    /** o Google respondeu quotaExceeded: o dia de hoje conta como esgotado */
    marcarEsgotada() { gravarAjuste(db, 'cota_esgotada_em', diaPacifico(agora())); },
    resumo() {
      const t = agora();
      const dia = diaPacifico(t);
      const usado = usadoHoje();
      const porMetodo = db.prepare('SELECT method AS metodo, COUNT(*) AS chamadas, SUM(cost) AS custo FROM quota_ledger WHERE day_pt = ? GROUP BY method ORDER BY custo DESC').all(dia);
      return { usado, limite: limite(), restam: Math.max(0, limite() - usado), dia, renovaEm: proximoReset(t).toISOString(), esgotada: lerAjuste(db, 'cota_esgotada_em') === dia, porMetodo, custos: custos() };
    },
  };
}
