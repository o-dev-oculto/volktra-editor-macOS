// Testes da fase 1 (fundação) do módulo YouTube. Rodar: node --test interface/youtube/testes
// Nenhum teste fala com o Google: o HTTP é simulado (mock do fetch) e o cofre usa uma cifra de teste.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'volktra-yt-'));
process.env.VOLKTRA_YT_DADOS = TMP;

const { abrirBanco, gravarAjuste } = await import('../armazem.mjs');
const { criarCota, diaPacifico, proximoReset, CotaInsuficiente } = await import('../cota.mjs');
const { criarClienteGoogle, motivoDoErro } = await import('../google.mjs');
const { criarOAuth, criarFluxos, desafioDe, urlDeLogin, ESCOPOS } = await import('../oauth.mjs');
const { criarCofre } = await import('../cofre.mjs');
const { criarServico } = await import('../servico.mjs');
const { hostLocal } = await import('../rotas.mjs');

const relogio = (iso) => { let t = new Date(iso); return { agora: () => t, ir: (novo) => { t = new Date(novo); } }; };
// cifra de teste (inverte os bytes e faz XOR) — só para provar que o arquivo não fica em texto puro
const cifraTeste = { cifrar: async (b) => Buffer.from(b.map((x) => x ^ 0x5a)).reverse(), decifrar: async (b) => Buffer.from(Buffer.from(b).reverse().map((x) => x ^ 0x5a)) };

/* ---------- fuso do reset ---------- */
test('dia do Pacífico e próximo reset (inverno, verão, virada do horário de verão, perto da meia-noite)', () => {
  assert.equal(diaPacifico(new Date('2026-12-01T12:00:00Z')), '2026-12-01');
  assert.equal(diaPacifico(new Date('2026-12-02T07:30:00Z')), '2026-12-01'); // 23:30 PST do dia 1
  assert.equal(proximoReset(new Date('2026-12-01T12:00:00Z')).toISOString(), '2026-12-02T08:00:00.000Z'); // PST = UTC-8 → 05:00 em Brasília
  assert.equal(proximoReset(new Date('2026-12-02T07:30:00Z')).toISOString(), '2026-12-02T08:00:00.000Z');
  assert.equal(proximoReset(new Date('2026-07-15T12:00:00Z')).toISOString(), '2026-07-16T07:00:00.000Z'); // PDT = UTC-7 → 04:00 em Brasília
  assert.equal(proximoReset(new Date('2026-03-07T20:00:00Z')).toISOString(), '2026-03-08T08:00:00.000Z'); // dia da virada (8/3/2026)
  assert.equal(proximoReset(new Date('2026-03-08T12:00:00Z')).toISOString(), '2026-03-09T07:00:00.000Z');
  assert.equal(proximoReset(new Date('2026-11-01T12:00:00Z')).toISOString(), '2026-11-02T08:00:00.000Z'); // volta do horário (1/11/2026)
});

/* ---------- cálculo de cota ---------- */
test('cota: soma do dia, checagem antes da chamada, reset e erro quotaExceeded', async () => {
  const db = await abrirBanco(':memory:');
  const r = relogio('2026-12-01T15:00:00Z');
  const cota = criarCota(db, { agora: r.agora });
  cota.registrar('search.list'); cota.registrar('videos.list'); cota.registrar('channels.list');
  assert.equal(cota.usadoHoje(), 102);                          // critério da fase 2: busca = 100 + 1 + 1
  cota.registrar('analytics.reports.query'); cota.registrar('oauth.token');
  assert.equal(cota.usadoHoje(), 102);                          // Analytics e OAuth não gastam a cota da Data API
  for (let i = 0; i < 84; i++) cota.registrar('search.list');   // 102 + 8400 = 8502
  assert.equal(cota.resumo().restam, 1498);
  assert.throws(() => cota.garantir('videos.insert'), (e) => e instanceof CotaInsuficiente && /Upload precisa de 1\.600 créditos, restam 1\.498/.test(e.message));
  assert.doesNotThrow(() => cota.garantir('videos.update'));
  // passou da meia-noite do Pacífico (08:00 UTC no inverno): zera
  r.ir('2026-12-02T07:59:59Z'); assert.equal(cota.usadoHoje(), 8502);
  r.ir('2026-12-02T08:00:01Z'); assert.equal(cota.usadoHoje(), 0);
  // o Google disse quotaExceeded: vale como esgotada mesmo que a conta local diga outra coisa
  cota.marcarEsgotada();
  assert.equal(cota.resumo().esgotada, true);
  assert.throws(() => cota.garantir('videos.list'), CotaInsuficiente);
  r.ir('2026-12-03T09:00:00Z'); assert.equal(cota.resumo().esgotada, false);
  // custos configuráveis (ex.: cota separada de search.list)
  gravarAjuste(db, 'cota_custos', { 'search.list': 1 });
  cota.registrar('search.list');
  assert.equal(cota.usadoHoje(), 1);
});

/* ---------- PKCE / OAuth ---------- */
test('PKCE S256 e URL de login', async () => {
  const { createHash } = await import('node:crypto');
  const { gerarPkce } = await import('../oauth.mjs');
  const { verificador, desafio } = gerarPkce();
  assert.match(verificador, /^[A-Za-z0-9_-]{43,128}$/);                 // RFC 7636: 43–128 caracteres sem reserva
  assert.equal(desafio, createHash('sha256').update(verificador).digest('base64url'));
  assert.equal(desafioDe('abc'), 'ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0'); // SHA-256("abc") conhecido
  const u = new URL(urlDeLogin({ clientId: 'x.apps.googleusercontent.com', redirectUri: 'http://127.0.0.1:4600/oauth/callback', escopos: [ESCOPOS.leitura], state: 'abc', desafio: 'd' }));
  const p = u.searchParams;
  assert.equal(u.origin, 'https://accounts.google.com');
  assert.equal(p.get('code_challenge_method'), 'S256');
  assert.equal(p.get('access_type'), 'offline');
  assert.match(p.get('prompt'), /consent/);
  assert.equal(p.get('redirect_uri'), 'http://127.0.0.1:4600/oauth/callback');
  assert.equal(p.get('state'), 'abc');
});
test('state do login só vale uma vez e expira em 10 min', () => {
  let t = 0; const f = criarFluxos({ agora: () => t });
  const a = f.novo({ x: 1 });
  assert.equal(f.tirar(a.state).x, 1);
  assert.equal(f.tirar(a.state), null);
  const b = f.novo({});
  t = 11 * 60_000;
  assert.equal(f.tirar(b.state), null);
  assert.equal(f.tirar(undefined), null);
});

/* ---------- cofre ---------- */
test('cofre: grava cifrado, relê depois de "reiniciar"', async () => {
  const arquivo = path.join(TMP, 'cofre-teste.dat');
  const c1 = criarCofre({ arquivo, ...cifraTeste });
  await c1.gravar('credenciais', { clientSecret: 'GOCSPX-segredo' });
  assert.ok(!fs.readFileSync(arquivo).toString('utf8').includes('GOCSPX-segredo'));
  const c2 = criarCofre({ arquivo, ...cifraTeste });
  assert.equal((await c2.ler('credenciais')).clientSecret, 'GOCSPX-segredo');
});
test('cofre DPAPI de verdade (Windows)', { skip: process.platform !== 'win32' }, async () => {
  const arquivo = path.join(TMP, 'cofre-dpapi.dat');
  await criarCofre({ arquivo }).gravar('k', { v: 'olá-çãé' });
  assert.ok(!fs.readFileSync(arquivo).toString('latin1').includes('ol'));
  assert.equal((await criarCofre({ arquivo }).ler('k')).v, 'olá-çãé');
});

/* ---------- cliente do Google (mock HTTP) ---------- */
function mockFetch(rotas) {
  const chamadas = [];
  const f = async (url, op = {}) => {
    const u = new URL(url);
    chamadas.push({ url: u, op });
    for (const [teste, resp] of rotas) if (teste(u, op)) {
      const r = typeof resp === 'function' ? resp(u, op) : resp;
      return new Response(JSON.stringify(r.corpo), { status: r.status || 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ error: { code: 404, message: 'sem mock' } }), { status: 404 });
  };
  f.chamadas = chamadas;
  return f;
}
test('cliente: anota a cota, bloqueia antes de chamar e entende quotaExceeded', async () => {
  const db = await abrirBanco(':memory:');
  const cota = criarCota(db);
  let esgotou = false;
  const f = mockFetch([[(u) => u.pathname.endsWith('/videos'), () => esgotou
    ? { status: 403, corpo: { error: { code: 403, errors: [{ reason: 'quotaExceeded' }], message: 'quota' } } }
    : { corpo: { items: [{ id: 'v1' }] } }]]);
  const g = criarClienteGoogle({ cota, fetch: f });
  const r = await g.chamar('videos.list', { part: ['snippet', 'statistics'], id: 'v1' }, { apiKey: 'K' });
  assert.equal(r.items[0].id, 'v1');
  assert.equal(f.chamadas[0].url.searchParams.get('part'), 'snippet,statistics');
  assert.equal(cota.usadoHoje(), 1);
  esgotou = true;
  await assert.rejects(g.chamar('videos.list', {}, { apiKey: 'K' }), (e) => e.codigo === 'quotaExceeded');
  assert.equal(cota.resumo().esgotada, true);
  const antes = f.chamadas.length;
  await assert.rejects(g.chamar('videos.list', {}, { apiKey: 'K' }), CotaInsuficiente);
  assert.equal(f.chamadas.length, antes); // nem chegou a chamar o Google
});
test('motivo do erro: Data API, OAuth e status', () => {
  assert.equal(motivoDoErro(403, { error: { errors: [{ reason: 'insufficientPermissions' }] } }), 'insufficientPermissions');
  assert.equal(motivoDoErro(400, { error: 'invalid_grant' }), 'invalid_grant');
  assert.equal(motivoDoErro(503, {}), 'backendError');
});

/* ---------- conexões: 2 canais, reiniciar e continuar logado ---------- */
test('conectar 2 canais, "reiniciar" e continuar logado; invalid_grant marca reconectar', async () => {
  const dbArq = path.join(TMP, 'servico.db');
  const cofreArq = path.join(TMP, 'cofre-servico.dat');
  let revogado = false, refreshValido = true;
  const canais = { 'code-A': { id: 'UCaaa', title: 'Canal A' }, 'code-B': { id: 'UCbbb', title: 'Canal B' } };
  const f = mockFetch([
    [(u, op) => u.href === 'https://oauth2.googleapis.com/token' && String(op.body).includes('grant_type=authorization_code'), (u, op) => {
      const p = new URLSearchParams(op.body);
      assert.ok(p.get('code_verifier')?.length >= 43, 'manda o code_verifier do PKCE');
      return { corpo: { access_token: 'at-' + p.get('code'), refresh_token: 'rt-' + p.get('code'), expires_in: 3599, scope: ESCOPOS.leitura } };
    }],
    [(u, op) => u.href === 'https://oauth2.googleapis.com/token' && String(op.body).includes('grant_type=refresh_token'), (u, op) => refreshValido
      ? { corpo: { access_token: 'at-novo-' + new URLSearchParams(op.body).get('refresh_token'), expires_in: 3599 } }
      : { status: 400, corpo: { error: 'invalid_grant' } }],
    [(u) => u.href.startsWith('https://oauth2.googleapis.com/revoke'), () => { revogado = true; return { corpo: {} }; }],
    [(u) => u.pathname.endsWith('/channels'), (u, op) => {
      const tok = op.headers.Authorization.replace('Bearer ', '');
      const code = tok.replace(/^at-(novo-rt-)?/, '');
      const c = canais[code];
      return { corpo: { items: [{ id: c.id, snippet: { title: c.title, thumbnails: { default: { url: 'https://yt3.ggpht.com/x' } } }, statistics: { subscriberCount: '10' } }] } };
    }],
  ]);
  async function montar() {
    const db = await abrirBanco(dbArq);
    const cota = criarCota(db);
    const urls = [];
    const s = criarServico({ db, cofre: criarCofre({ arquivo: cofreArq, ...cifraTeste }), cota, google: criarClienteGoogle({ cota, fetch: f }), oauth: criarOAuth({ fetch: f }),
      fluxos: criarFluxos(), redirectUri: 'http://127.0.0.1:4600/oauth/callback', abrirNavegador: (u) => urls.push(u) });
    return { s, db, urls };
  }
  const a = await montar();
  await assert.rejects(a.s.iniciarLogin(), /Client ID/);
  await a.s.salvarCredenciais({ apiKey: 'AIzaSyA-teste-teste-teste-teste-teste12', clientId: '123-abc.apps.googleusercontent.com', clientSecret: 'GOCSPX-x' });
  for (const code of ['code-A', 'code-B']) {
    await a.s.iniciarLogin();
    const state = new URL(a.urls.at(-1)).searchParams.get('state');
    await a.s.concluirLogin({ state, code });
  }
  await assert.rejects(a.s.concluirLogin({ state: 'falso', code: 'code-A' }), /expirou ou já foi usado/);
  assert.deepEqual(a.s.listarConexoes().map((c) => c.titulo), ['Canal A', 'Canal B']);
  assert.ok(!JSON.stringify(await a.s.credenciais()).includes('GOCSPX'), 'o front nunca recebe o secret');
  // o banco não tem token nenhum
  const bruto = fs.readFileSync(dbArq).toString('latin1') + (fs.existsSync(dbArq + '-wal') ? fs.readFileSync(dbArq + '-wal').toString('latin1') : '');
  assert.ok(!bruto.includes('rt-code-A') && !bruto.includes('GOCSPX'));

  // "reinicia o app": tudo novo, mesmo banco e mesmo cofre → continua logado (renova pelo refresh token)
  a.db.close();
  const b = await montar();
  assert.equal(b.s.listarConexoes().length, 2);
  const idB = b.s.listarConexoes()[1].id;
  const r = await b.s.chamarComo(idB, 'channels.list', { part: 'snippet', mine: 'true' });
  assert.equal(r.items[0].snippet.title, 'Canal B');
  assert.equal((await b.s.testar()).conexoes.every((c) => c.ok), true);

  // permissão que falta → erro claro (pedir escopo incremental)
  await assert.rejects(b.s.tokenDe(idB, 'upload'), (e) => e.codigo === 'insufficientPermissions');
  // refresh token revogado → "reconectar"
  b.db.close();
  const c = await montar();
  refreshValido = false;
  await assert.rejects(c.s.tokenDe(idB), (e) => e.codigo === 'invalid_grant');
  assert.equal(c.s.listarConexoes()[1].status, 'reconectar');
  // remover revoga no Google
  assert.equal(await c.s.removerConexao(idB), true);
  assert.equal(revogado, true);
  assert.equal(c.s.listarConexoes().length, 1);
  c.db.close();
});

test('API local só aceita Host localhost/127.0.0.1 na porta certa', () => {
  assert.equal(hostLocal({ headers: { host: '127.0.0.1:4600' } }, 4600), true);
  assert.equal(hostLocal({ headers: { host: 'localhost:4600' } }, 4600), true);
  assert.equal(hostLocal({ headers: { host: 'evil.com:4600' } }, 4600), false);
  assert.equal(hostLocal({ headers: {} }, 4600), false);
});
