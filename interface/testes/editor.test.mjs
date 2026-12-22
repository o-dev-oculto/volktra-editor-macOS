// Editor de linha do tempo: volume dos sons, voltar atrás quando a geração falha ou é cancelada, desfazer, faixa de sons.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { abrirPrograma, abrirTela, api, espera, lerJson, projetoDoEditor } from './apoio.mjs';

let prog, tela;
before(async () => { prog = await abrirPrograma(); });
after(async () => { await tela?.nav.close(); await prog?.fechar(); });
const fim = async (id, ms = 90_000) => { for (const ate = Date.now() + ms; Date.now() < ate;) { const { d } = await api(prog, `/api/projetos/${id}/editor/aplicar`); if (!d.rodando) return d; await espera(250); } throw new Error('demorou'); };

test('aplicar: gera o vídeo e mantém o volume e os outros campos dos sons', async () => {
  const P = projetoDoEditor(prog, 'gera', 2), e = lerJson(P, 'edicao.json');
  assert.equal((await api(prog, '/api/projetos/gera/editor/aplicar', { carimbos: e.carimbos, sons: e.sons })).status, 200);
  const j = await fim('gera'); assert.equal(j.erro, null); assert.equal(j.pronto, true);
  assert.deepEqual(lerJson(P, 'edicao.json').sons, [{ t: 2, som: 'ding', vol: 0.15, nota: 'fica' }]);
  assert.ok(fs.statSync(path.join(P, 'video_editado.mp4')).size > 1000);
});

test('geração que falha: o edicao.json volta (o corte não acumula)', async () => {
  const P = projetoDoEditor(prog, 'falha', 2), antes = fs.readFileSync(path.join(P, 'edicao.json'), 'utf8');
  fs.writeFileSync(path.join(P, 'a.mp4'), 'isto nao e um video');
  await api(prog, '/api/projetos/falha/editor/aplicar', { carimbos: [], cortar: [[0.5, 1]] });
  const j = await fim('falha'); assert.ok(j.erro); assert.equal(j.pronto, false);
  assert.equal(fs.readFileSync(path.join(P, 'edicao.json'), 'utf8'), antes);
});

test('na tela: desfazer volta o texto e a altura; som arrasta, muda volume e apaga; cancelar mantém as mudanças', async (t) => {
  const P = projetoDoEditor(prog, 'tela', 60), antes = fs.readFileSync(path.join(P, 'edicao.json'), 'utf8');
  tela = await abrirTela(prog); if (!tela) return t.skip('sem Edge/Chrome');
  const { pag, erros, caixas } = tela;
  await pag.evaluate(() => { irPara('lista'); return carregarLista(); }); await pag.evaluate(() => ED.abrir('tela')); await pag.waitForSelector('#m-editor .ed-car');
  const tocar = async (sel, dx = 0) => { const r = await pag.locator(sel).first().boundingBox(); await pag.mouse.move(r.x + 6, r.y + 8); await pag.mouse.down(); if (dx) await pag.mouse.move(r.x + 6 + dx, r.y + 8, { steps: 4 }); await pag.mouse.up(); };
  await tocar('#m-editor .ed-car');
  await pag.fill('#ed-c-txt', 'MUDADO'); await pag.press('#ed-c-txt', 'Enter');
  assert.match(await pag.textContent('#ed-status'), /^1 alteração/);
  await pag.click('#ed-desfazer');
  assert.match(await pag.textContent('#m-editor .ed-car span'), /ORIGINAL/); assert.equal(await pag.textContent('#ed-status'), 'Sem alterações');
  const y0 = await pag.inputValue('#ed-g-y');
  await pag.evaluate(() => { const i = document.querySelector('#ed-g-y'); for (const v of [1000, 1050, 1100]) { i.value = v; i.dispatchEvent(new Event('input')); } i.dispatchEvent(new Event('change')); });
  await pag.click('#ed-desfazer'); assert.equal(await pag.inputValue('#ed-g-y'), y0);
  // sons
  await tocar('#m-editor .ed-som', 80);
  const t1 = +(await pag.inputValue('#ed-s-t')); assert.ok(t1 > 2.5, 'o som andou: ' + t1);
  await pag.evaluate(() => { const i = document.querySelector('#ed-s-vol'); i.value = 60; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); });
  assert.match(await pag.getAttribute('#m-editor .ed-som', 'title'), /60%/);
  // cancelar no meio
  await pag.click('#ed-aplicar'); await pag.click('.aviso-app .botao:not(.fantasma)');
  await pag.waitForSelector('#ed-cancelar:not(.escondido)'); await espera(700); await pag.click('#ed-cancelar');
  await pag.waitForFunction(() => /Cancelado/.test(document.querySelector('#ed-status').textContent), null, { timeout: 20_000 });
  assert.match(await pag.textContent('#ed-status'), /Suas mudanças continuam aqui/);
  assert.equal(await pag.isEnabled('#ed-aplicar'), true); assert.equal(+(await pag.inputValue('#ed-s-t')), t1);
  assert.equal(fs.readFileSync(path.join(P, 'edicao.json'), 'utf8'), antes);
  await pag.click('#ed-s-apagar'); assert.equal(await pag.locator('#m-editor .ed-som').count(), 0);
  assert.deepEqual(erros, []); assert.deepEqual(caixas, []);
});
