// Envio de arquivos: nomes repetidos, nome igual ao do resultado, envio que cai no meio, continuar de onde parou, exclusão.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { abrirPrograma, api, lerJson, espera, video } from './apoio.mjs';
import { nomesDoPedido } from '../envio.mjs';

let prog;
before(async () => { prog = await abrirPrograma(); });
after(() => prog?.fechar());
const P = (id) => path.join(prog.projetos, 'video-' + id);
const mandar = (id, a, corpo) => fetch(`${prog.url}/api/projetos/${id}/arquivo?tipo=${a.tipo}&nome=${encodeURIComponent(a.salvo)}`, { method: 'PUT', body: corpo });
const criar = (titulo, arquivos, extra = {}) => api(prog, '/api/projetos', { titulo, formato: 'somente-video', roteiro: 'x', arquivos, ...extra });
const A = Buffer.alloc(3000, 'a'), B = Buffer.alloc(4000, 'b');

test('nomes: repetido ganha número, nome do resultado ganha "original-"', () => {
  const r = nomesDoPedido([{ tipo: 'video', nome: 'a.mp4' }, { tipo: 'video', nome: 'A.mp4' }, { tipo: 'video', nome: 'video_editado.mp4' }, { tipo: 'material', nome: 'a.mp4' }], (n) => n);
  assert.deepEqual(r.map((x) => x.salvo), ['a.mp4', 'A-2.mp4', 'original-video_editado.mp4', 'a.mp4']);
});

test('dois vídeos com o mesmo nome chegam inteiros e na ordem', async () => {
  const { status, d } = await criar('iguais', [{ tipo: 'video', nome: 'clipe.mp4', tamanho: A.length }, { tipo: 'video', nome: 'clipe.mp4', tamanho: B.length }]);
  assert.equal(status, 201);
  for (const [i, c] of [[1, B], [0, A]]) assert.equal((await mandar('iguais', d.arquivos[i], c)).status, 200);
  assert.equal((await api(prog, '/api/projetos/iguais/concluir', {})).status, 200);
  const ped = lerJson(P('iguais'), 'pedido.json');
  assert.deepEqual(ped.videos, ['clipe.mp4', 'clipe-2.mp4']);
  assert.deepEqual(ped.videos.map((v) => fs.statSync(path.join(P('iguais'), v)).size), [A.length, B.length]);
});

test('vídeo chamado video_editado.mp4 não conta como pronto', async () => {
  const { d } = await criar('nome do resultado', [{ tipo: 'video', nome: 'video_editado.mp4', tamanho: A.length }]);
  await mandar('nome-do-resultado', d.arquivos[0], A); await api(prog, '/api/projetos/nome-do-resultado/concluir', {});
  const p = (await api(prog, '/api/projetos')).d.find((x) => x.id === 'nome-do-resultado');
  assert.equal(p.status, 'aguardando'); assert.equal(!!p.editado, false); assert.deepEqual(p.videos, ['original-video_editado.mp4']);
});

test('envio que cai no meio: nada pela metade, e dá para continuar', async () => {
  const lista = [{ tipo: 'video', nome: '1.mp4', tamanho: A.length }, { tipo: 'video', nome: '2.mp4', tamanho: B.length }];
  const { d } = await criar('caiu', lista);
  await mandar('caiu', d.arquivos[0], A);
  await new Promise((ok) => { // corta a conexão com metade do 2º arquivo
    const r = http.request(`${prog.url}/api/projetos/caiu/arquivo?tipo=video&nome=2.mp4`, { method: 'PUT', headers: { 'Content-Length': B.length } });
    r.on('error', () => {}); r.on('close', ok); r.write(B.subarray(0, 2000)); setTimeout(() => r.destroy(), 200);
  });
  await espera(500);
  assert.deepEqual(fs.readdirSync(P('caiu')).filter((n) => /parcial|^2/.test(n)), []);
  assert.equal((await api(prog, '/api/projetos/caiu/concluir', {})).status, 409);
  const e = (await api(prog, '/api/projetos/caiu/envio')).d;
  assert.deepEqual([e.total, e.faltam.map((x) => x.nome)], [2, ['2.mp4']]);
  assert.equal((await criar('caiu', lista)).status, 409, 'sem pedir para continuar, não mexe no envio parado');
  const r = await criar('caiu', lista, { continuarEnvio: true });
  assert.deepEqual(r.d.arquivos.map((x) => x.chegou), [true, false]);
  await mandar('caiu', r.d.arquivos[1], B);
  assert.equal((await api(prog, '/api/projetos/caiu/concluir', {})).status, 200);
  assert.deepEqual(lerJson(P('caiu'), 'pedido.json').videos, ['1.mp4', '2.mp4']);
});

test('excluir: só apaga o projeto pedido', async () => {
  await criar('vai embora', []); await criar('fica', []);
  assert.equal((await api(prog, '/api/projetos/nao-existe-esse', undefined, 'DELETE')).status, 404);
  assert.equal((await api(prog, '/api/projetos/vai-embora', undefined, 'DELETE')).status, 200);
  assert.equal(fs.existsSync(P('vai-embora')), false); assert.equal(fs.existsSync(P('fica')), true);
});

test('excluir durante o envio é recusado', async () => {
  const { d } = await criar('chegando', [{ tipo: 'video', nome: 'v.mp4', tamanho: 9000 }]);
  const r = http.request(`${prog.url}/api/projetos/chegando/arquivo?tipo=video&nome=${d.arquivos[0].salvo}`, { method: 'PUT', headers: { 'Content-Length': 9000 } });
  r.on('error', () => {}); r.write(Buffer.alloc(1000)); await espera(300);
  assert.equal((await api(prog, '/api/projetos/chegando', undefined, 'DELETE')).status, 409);
  assert.equal((await api(prog, '/api/projetos')).d.find((x) => x.id === 'chegando').enviandoAgora, true);
  r.destroy(); await espera(300);
  assert.equal((await api(prog, '/api/projetos/chegando', undefined, 'DELETE')).status, 200);
});

test('vídeo tocado pelo fim (Range por sufixo) e miniatura do cartão', async () => {
  video(path.join(P('fica'), 'video_editado.mp4'), { seg: 1 });
  const tam = fs.statSync(path.join(P('fica'), 'video_editado.mp4')).size, u = `${prog.url}/projetos/fica/video_editado.mp4`;
  const r = await fetch(u, { headers: { Range: 'bytes=-100' } });
  assert.equal(r.status, 206); assert.equal(r.headers.get('content-range'), `bytes ${tam - 100}-${tam - 1}/${tam}`); assert.equal((await r.arrayBuffer()).byteLength, 100);
  assert.equal((await fetch(u, { headers: { Range: `bytes=${tam + 5}-` } })).status, 416);
  const p = (await api(prog, '/api/projetos')).d.find((x) => x.id === 'fica'), mini = await fetch(prog.url + p.miniatura);
  assert.equal(mini.status, 200); assert.equal(Buffer.from(await mini.arrayBuffer()).subarray(0, 2).toString('hex'), 'ffd8');
});

test('limpeza: mede por trás, só apaga o que mediu', async () => {
  const T = path.join(P('fica'), 'trabalho'); fs.mkdirSync(T, { recursive: true });
  fs.writeFileSync(path.join(T, 'efeitos.wav'), Buffer.alloc(200_000));
  const velho = new Date(Date.now() - 3 * 3600_000); fs.utimesSync(path.join(T, 'efeitos.wav'), velho, velho); fs.utimesSync(T, velho, velho);
  const fim = async (qual) => { assert.equal((await api(prog, '/api/limpeza/' + qual, {})).status, 200); for (let i = 0; i < 60; i++) { const { d } = await api(prog, '/api/limpeza'); if (!d.rodando) return d; await espera(200); } throw new Error('demorou'); };
  const m = await fim('medir'); assert.equal(m.erro, null); assert.ok(m.resultado.bytes >= 200_000, JSON.stringify(m.resultado));
  const l = await fim('limpar'); assert.equal(l.erro, null); assert.ok(l.resultado.liberados >= 200_000);
  assert.equal(fs.existsSync(path.join(T, 'efeitos.wav')), false); assert.equal(fs.existsSync(path.join(P('fica'), 'video_editado.mp4')), true);
});
