// Editor de cenas (vídeo animado): cancelar no meio devolve o edicao.json e o vídeo de antes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { abrirPrograma, api, espera, gravar, video } from './apoio.mjs';

let prog;
before(async () => { prog = await abrirPrograma(); });
after(() => prog?.fechar());

test('cancelar no Editor de cenas: o edicao.json e o vídeo ficam como estavam', async () => {
  const P = path.join(prog.projetos, 'video-cenas'), arq = path.join(P, 'edicao.json'), pronto = path.join(P, 'video_editado.mp4');
  gravar(path.join(P, 'pedido.json'), { titulo: 'cenas', id: 'cenas', formato: 'animado', tipo: 'animado', orientacao: 'vertical', videos: [], status: 'pronto', criadoEm: new Date().toISOString() });
  gravar(arq, { tipo: 'animado', orientacao: 'vertical', musica: false, legenda: { ativa: false }, cenas: [{ tipo: 'titulo', txt: 'ANTES', dur: 20 }, { tipo: 'texto', txt: 'fim', dur: 10 }] });
  video(pronto);
  const antes = fs.readFileSync(arq, 'utf8'), v0 = fs.statSync(pronto).mtimeMs;
  const { d } = await api(prog, '/api/projetos/cenas/cenas');
  const r = await api(prog, '/api/projetos/cenas/cenas/aplicar', { cenas: [{ ...d.cenas[0], txt: 'MUDOU' }, ...d.cenas.slice(1)], carimbos: [], sons: [] });
  assert.equal(r.status, 200, JSON.stringify(r.d));
  await espera(1200); assert.notEqual(fs.readFileSync(arq, 'utf8'), antes, 'a geração tem que ter começado');
  await api(prog, '/api/projetos/cenas/cenas/cancelar', {});
  let j; for (let i = 0; i < 60; i++) { j = (await api(prog, '/api/projetos/cenas/cenas/job')).d; if (!j.rodando) break; await espera(250); }
  assert.deepEqual([j.rodando, j.cancelado, j.pronto], [false, true, false]);
  assert.equal(fs.readFileSync(arq, 'utf8'), antes); assert.equal(fs.statSync(pronto).mtimeMs, v0);
});
