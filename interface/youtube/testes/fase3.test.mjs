// Testes da fase 3 (Painel / Analytics) do módulo YouTube. Rodar: node --test interface/youtube/testes
// O Analytics é simulado: nenhum teste fala com o Google.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.VOLKTRA_YT_DADOS = fs.mkdtempSync(path.join(os.tmpdir(), 'volktra-yt3-'));
const { abrirBanco } = await import('../armazem.mjs');
const { ESCOPOS } = await import('../oauth.mjs');
const { ErroGoogle } = await import('../google.mjs');
const { criarPainel, somarDias, diasEntre, montarPeriodo, variacao, lerLinhas, registrarProvedorReceita, removerProvedorReceita } = await import('../painel.mjs');

test('datas, período e variação', () => {
  assert.equal(somarDias('2026-12-01', -1), '2026-11-30');
  assert.equal(somarDias('2024-02-28', 1), '2024-02-29');            // ano bissexto
  assert.equal(diasEntre('2026-11-01', '2026-11-28'), 28);
  const p = montarPeriodo({ dias: 28 }, '2026-11-28');
  assert.deepEqual([p.de, p.ate, p.anterior.de, p.anterior.ate], ['2026-11-01', '2026-11-28', '2026-10-04', '2026-10-31']);
  assert.equal(montarPeriodo({ dias: 999 }, '2026-11-28').dias, 28);   // período inválido = 28
  const c = montarPeriodo({ de: '2026-11-10', ate: '2026-11-01' }, 'x'); // invertido: arruma
  assert.deepEqual([c.de, c.ate, c.dias, c.anterior.de, c.anterior.ate], ['2026-11-01', '2026-11-10', 10, '2026-10-22', '2026-10-31']);
  assert.equal(variacao(150, 100), 0.5);
  assert.equal(variacao(50, 100), -0.5);
  assert.equal(variacao(10, 0), null);
  assert.equal(variacao(null, 10), null);
  assert.deepEqual(lerLinhas({ columnHeaders: [{ name: 'day' }, { name: 'views' }], rows: [['2026-11-01', 5]] }), [{ day: '2026-11-01', views: 5 }]);
});

/* ---------- canais simulados ---------- */
const HOJE = '2026-12-01';
// views do dia = nº de dias desde 2026-01-01 (cresce 1 por dia) × fator do canal → dá para conferir as somas exatas
const indice = (d) => diasEntre('2026-01-01', d);
async function montar({ escoposB = [ESCOPOS.leitura, ESCOPOS.analytics, ESCOPOS.receita] } = {}) {
  const db = await abrirBanco(':memory:');
  const ins = db.prepare('INSERT INTO connections(id, channel_id, title, avatar_url, scopes, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  ins.run('c_a', 'UCa', 'Canal A', null, [ESCOPOS.leitura, ESCOPOS.analytics, ESCOPOS.receita].join(' '), 'ok', '2026-01-01T00:00:00Z');
  ins.run('c_b', 'UCb', 'Canal B', null, escoposB.join(' '), 'ok', '2026-01-02T00:00:00Z');
  ins.run('c_c', 'UCc', 'Canal C (sem métricas)', null, ESCOPOS.leitura, 'ok', '2026-01-03T00:00:00Z');
  const chamadas = [];
  const fator = { c_a: 10, c_b: 1 };
  const servico = {
    async chamarComo(id, metodo, params) {
      chamadas.push({ id, metodo, params });
      if (metodo === 'channels.list') return { items: [{ statistics: { subscriberCount: id === 'c_a' ? '5000' : '700', viewCount: '1', videoCount: '3' } }] };
      const comReceita = params.metrics.includes('estimatedRevenue');
      if (comReceita && id === 'c_b') throw new ErroGoogle('forbidden', 'sem receita', 403); // B não é monetizado
      const ultimo = somarDias(HOJE, -2);                                                    // atraso de 2 dias
      const rows = [];
      for (let d = params.startDate; d <= params.endDate && d <= ultimo; d = somarDias(d, 1)) {
        const v = indice(d) * fator[id];
        rows.push([d, v, v * 2, 3, 1, ...(comReceita ? [v / 100] : [])]);
      }
      return { columnHeaders: [{ name: 'day' }, ...['views', 'estimatedMinutesWatched', 'subscribersGained', 'subscribersLost', ...(comReceita ? ['estimatedRevenue'] : [])].map((name) => ({ name }))], rows };
    },
  };
  let t = new Date(HOJE + 'T18:00:00Z');
  const painel = criarPainel({ db, servico, agora: () => t });
  return { db, painel, chamadas, avancarHoras: (h) => { t = new Date(t.getTime() + h * 3600_000); } };
}
const somaIndices = (de, ate) => { let s = 0; for (let d = de; d <= ate; d = somarDias(d, 1)) s += indice(d); return s; };

test('1º sync baixa ~2 anos por canal com permissão; canal sem permissão fica de fora', async () => {
  const { painel, chamadas } = await montar();
  const r = await painel.sincronizar();
  assert.deepEqual(r.map((x) => x.id), ['c_a', 'c_b']);
  const qa = chamadas.find((c) => c.id === 'c_a' && c.metodo === 'analytics.reports.query').params;
  assert.equal(qa.ids, 'channel==MINE');
  assert.equal(qa.dimensions, 'day');
  assert.equal(qa.metrics, 'views,estimatedMinutesWatched,subscribersGained,subscribersLost,estimatedRevenue');
  assert.equal(qa.endDate, HOJE);
  assert.equal(qa.startDate, somarDias(HOJE, -740));
});

test('painel 28 dias: termina no último dia com dados, compara com os 28 anteriores, soma os canais', async () => {
  const { painel } = await montar();
  await painel.sincronizar();
  const p = await painel.painel({ dias: 28 });
  const fim = somarDias(HOJE, -2);
  assert.equal(p.periodo.ate, fim);
  assert.equal(p.periodo.de, somarDias(fim, -27));
  const a = p.canais.find((c) => c.id === 'c_a');
  const atual = somaIndices(p.periodo.de, p.periodo.ate) * 10, anterior = somaIndices(p.periodo.anterior.de, p.periodo.anterior.ate) * 10;
  assert.equal(a.kpis.views.atual, atual);
  assert.equal(a.kpis.views.anterior, anterior);
  assert.ok(Math.abs(a.kpis.views.variacao - (atual - anterior) / anterior) < 1e-12);
  assert.equal(a.kpis.minutos.atual, atual * 2);
  assert.equal(a.kpis.inscritos.atual, 28 * 2);                 // ganhos 3 − perdidos 1 por dia
  assert.ok(Math.abs(a.kpis.receita.atual - atual / 100) < 1e-9);
  assert.equal(a.inscritosTotal, 5000);
  assert.equal(a.serie.length, 28);
  assert.equal(a.serie.at(-1).views, indice(fim) * 10);
  const b = p.canais.find((c) => c.id === 'c_b');
  assert.equal(b.kpis.receita.atual, null);                     // B não é monetizado → sem receita, sem erro
  assert.equal(b.receitaIndisponivel, true);
  const c = p.canais.find((x) => x.id === 'c_c');
  assert.equal(c.semPermissao, true);
  assert.equal(c.semDados, true);
  // totais = A + B
  assert.equal(p.totais.kpis.views.atual, atual + atual / 10);
  assert.equal(p.totais.inscritosTotal, 5700);
  assert.equal(p.totais.serie.at(-1).views, indice(fim) * 11);
  assert.equal(p.totais.canais, 2);
});

test('365 dias tem o ano anterior inteiro para comparar', async () => {
  const { painel } = await montar();
  await painel.sincronizar();
  const p = await painel.painel({ dias: 365 });
  const a = p.canais.find((c) => c.id === 'c_a');
  assert.ok(p.periodo.anterior.de >= somarDias(HOJE, -740));
  assert.equal(a.kpis.views.anterior, somaIndices(p.periodo.anterior.de, p.periodo.anterior.ate) * 10);
});

test('sync a cada 6 h: dentro das 6 h não chama; depois só busca os últimos dias; "Atualizar" força', async () => {
  const { painel, chamadas, avancarHoras } = await montar();
  await painel.sincronizar();
  const n = chamadas.length;
  await painel.sincronizar();
  assert.equal(chamadas.length, n);
  avancarHoras(6.1);
  await painel.sincronizar();
  const q = chamadas.slice(n).find((c) => c.metodo === 'analytics.reports.query' && c.id === 'c_a').params;
  assert.equal(q.startDate, somarDias(somarDias(HOJE, -2), -7));   // refaz os últimos 7 dias (o YouTube revisa)
  const m = chamadas.length;
  await painel.sincronizar({ forcar: true });
  assert.ok(chamadas.length > m);
  // B: depois de descobrir que não tem receita, nem tenta mais (1 chamada só por sync)
  const doB = chamadas.slice(m).filter((c) => c.id === 'c_b' && c.metodo === 'analytics.reports.query');
  assert.equal(doB.length, 1);
  assert.ok(!doB[0].params.metrics.includes('estimatedRevenue'));
});

test('intervalo personalizado mais antigo que o baixado: busca só o pedaço que falta', async () => {
  const { painel, chamadas } = await montar();
  await painel.sincronizar();
  const n = chamadas.length;
  const p = await painel.painel({ de: '2024-01-01', ate: '2024-01-31' });
  const novas = chamadas.slice(n).filter((c) => c.metodo === 'analytics.reports.query' && c.id === 'c_a').map((c) => c.params);
  assert.ok(novas.some((q) => q.startDate === '2023-12-01' && q.endDate === somarDias(somarDias(HOJE, -740), -1)));
  assert.equal(p.periodo.personalizado, true);
  assert.equal(p.canais.find((c) => c.id === 'c_a').serie.length, 31);
});

test('falta de permissão no meio do caminho vira erro do canal, não derruba o painel', async () => {
  const { painel, db } = await montar();
  db.prepare("UPDATE connections SET status = 'reconectar' WHERE id = 'c_b'").run();
  const r = await painel.sincronizar();
  assert.deepEqual(r.map((x) => x.id), ['c_a']);
  const p = await painel.painel({ dias: 7 });
  assert.equal(p.canais.find((c) => c.id === 'c_b').status, 'reconectar');
});

test('RevenueProvider: receita de fora entra no painel', async () => {
  const { painel } = await montar();
  await painel.sincronizar();
  registrarProvedorReceita({ id: 'teste', nome: 'Loja teste', receita: async ({ de }) => [{ date: de, valor: de > '2026-11-01' ? 300 : 100, moeda: 'BRL' }] });
  try {
    const p = await painel.painel({ dias: 7 });
    assert.deepEqual(p.receitasExternas[0], { id: 'teste', nome: 'Loja teste', atual: 300, anterior: 300, variacao: 0 });
  } finally { removerProvedorReceita('teste'); }
  assert.throws(() => registrarProvedorReceita({ id: 'x' }), /inválido/);
});
