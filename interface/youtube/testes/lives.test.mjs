// Testes da aba LIVES do módulo YouTube (Google simulado). Rodar: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.VOLKTRA_YT_DADOS = fs.mkdtempSync(path.join(os.tmpdir(), 'volktra-yt-lv-'));
const { abrirBanco } = await import('../armazem.mjs');
const { criarCota } = await import('../cota.mjs');
const { criarLives, parametrosLive, normalizarFiltrosLive, cardLive, ordenarLives } = await import('../lives.mjs');
const { criarIdeias } = await import('../ideias.mjs');

const AGORA = new Date('2026-12-02T20:00:00Z');
const live = (id, viewers, views, ao = true) => ({
  id, snippet: { title: 'Live ' + id, channelId: 'UC' + id, channelTitle: 'Canal ' + id, liveBroadcastContent: ao ? 'live' : 'none', thumbnails: { high: { url: 'https://i/' + id } } },
  statistics: { viewCount: String(views), likeCount: '10' },
  liveStreamingDetails: { actualStartTime: '2026-12-02T18:00:00Z', ...(viewers !== null ? { concurrentViewers: String(viewers) } : {}), ...(ao ? {} : { actualEndTime: '2026-12-02T19:30:00Z' }) },
});
async function montar(videos) {
  const db = await abrirBanco(':memory:');
  const cota = criarCota(db, { agora: () => AGORA });
  const chamadas = [];
  const servico = {
    async chamarComChave(metodo, params) {
      chamadas.push({ metodo, params }); cota.registrar(metodo);
      if (metodo === 'search.list') return { items: videos.map((v) => ({ id: { videoId: v.id } })) };
      if (metodo === 'videos.list') return { items: videos.filter((v) => params.id.split(',').includes(v.id)) };
      if (metodo === 'channels.list') return { items: params.id.split(',').map((id) => ({ id, snippet: { thumbnails: { default: { url: 'a' } } }, statistics: { subscriberCount: '1000' } })) };
    },
  };
  let t = AGORA.getTime();
  return { db, cota, chamadas, lv: criarLives({ db, servico, cota, agora: () => t }), ir: (ms) => { t += ms; }, ideias: criarIdeias({ db, servico, cota, agora: () => t }) };
}

test('parâmetros: só vídeos ao vivo (eventType), ordem por audiência; programadas por data', () => {
  const { filtros } = normalizarFiltrosLive({ q: '  GTA   6 ', idioma: 'pt', regiao: 'BR' });
  assert.deepEqual(parametrosLive(filtros), { part: 'snippet', type: 'video', eventType: 'live', maxResults: 50, q: 'GTA 6', order: 'viewCount', relevanceLanguage: 'pt', regionCode: 'BR' });
  assert.equal(parametrosLive(normalizarFiltrosLive({ q: 'x', tipo: 'encerradas' }).filtros).eventType, 'completed');
  assert.equal(parametrosLive(normalizarFiltrosLive({ q: 'x', tipo: 'programadas' }).filtros).order, 'date');
  assert.equal(normalizarFiltrosLive({ q: 'GTA 6' }).chave, normalizarFiltrosLive({ q: 'gta  6' }).chave, 'mesma busca, mesma chave');
});

test('ao vivo: ordena por quem está assistindo AGORA e tira a live que já acabou', async () => {
  const { lv, chamadas, cota } = await montar([live('a', 1200, 5000), live('b', 98000, 300000), live('c', null, 50), live('d', 0, 0, false), live('e', 4500, 9000)]);
  const r = await lv.buscar({ q: 'gta 6' });
  assert.deepEqual(r.itens.map((i) => i.id), ['b', 'e', 'a', 'c']);
  assert.equal(r.itens[0].assistindo, 98000);
  assert.equal(r.itens[0].estado, 'ao-vivo');
  assert.equal(r.totalAoVivo, 98000 + 4500 + 1200);
  assert.equal(chamadas[0].params.eventType, 'live');
  assert.match(chamadas[1].params.part, /liveStreamingDetails/);
  assert.equal(r.creditos, 102);
  assert.equal(cota.usadoHoje(), 102);
});

test('cache: ao vivo vale 10 min; encerradas ordenam por views; não aparece nas buscas recentes das Ideias', async () => {
  const m = await montar([live('a', 10, 500, false), live('b', 10, 9000, false)]);
  const r1 = await m.lv.buscar({ q: 'gta 6', tipo: 'encerradas' });
  assert.deepEqual(r1.itens.map((i) => i.id), ['b', 'a']);
  assert.equal(r1.itens[0].duracaoS, 5400);
  const r2 = await m.lv.buscar({ q: 'GTA 6', tipo: 'encerradas' });
  assert.equal(r2.doCache, true); assert.equal(r2.creditos, 0);
  const m2 = await montar([live('x', 5, 5)]);
  await m2.lv.buscar({ q: 'gta 6' });
  m2.ir(9 * 60_000); assert.equal((await m2.lv.buscar({ q: 'gta 6' })).doCache, true);
  m2.ir(2 * 60_000); assert.equal((await m2.lv.buscar({ q: 'gta 6' })).doCache, false, 'passou de 10 min: busca de novo');
  assert.equal(m2.ideias.recentes().length, 0, 'buscas de live ficam fora das recentes da aba Ideias');
  await assert.rejects(m2.lv.buscar({ q: '  ' }), /Escreva/);
});

test('card: programada e ordem das programadas', () => {
  const p = cardLive({ id: 'p', snippet: { liveBroadcastContent: 'upcoming' }, statistics: {}, liveStreamingDetails: { scheduledStartTime: '2026-12-03T20:00:00Z' } }, null);
  assert.equal(p.estado, 'programada');
  assert.equal(p.assistindo, null);
  const l = ordenarLives([{ programadaPara: '2026-12-05' }, { programadaPara: '2026-12-03' }], 'programadas');
  assert.equal(l[0].programadaPara, '2026-12-03');
});
