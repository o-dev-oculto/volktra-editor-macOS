// Telas: todas abrem sem erro, sem as caixas do navegador, rascunho, filtros, envio pela tela e o básico do Vídeo animado.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { abrirPrograma, abrirTela, api, gravar, lerJson, RAIZ, video } from './apoio.mjs';

let prog, tela;
before(async () => {
  prog = await abrirPrograma();
  const nomes = [['receita-de-bolo', 'Receita de bolo', 'animado', true], ['aula-de-ingles', 'Aula de Inglês', 'somente-video', false], ['viagem', 'Viagem', 'somente-video', true]];
  for (const [i, [id, titulo, formato, pronto]] of nomes.entries()) {
    const P = path.join(prog.projetos, 'video-' + id);
    gravar(path.join(P, 'pedido.json'), { titulo, id, formato, videos: [], status: 'aguardando', criadoEm: new Date(Date.UTC(2026, 0, i + 1)).toISOString() });
    if (pronto) video(path.join(P, 'video_editado.mp4'), { seg: 1 });
  }
  tela = await abrirTela(prog);
});
after(async () => { await tela?.nav.close(); await prog?.fechar(); });

test('nenhuma tela usa as caixas do navegador (alert, confirm, prompt)', () => {
  const dir = path.join(RAIZ, 'interface', 'publico');
  for (const f of fs.readdirSync(dir).filter((n) => /\.(js|html)$/.test(n) && n !== 'avisos.js')) {
    const achou = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter((l) => /(^|[^\w.$'"])(alert|confirm|prompt)\(/.test(l));
    assert.deepEqual(achou, [], f);
    // confirmar/perguntar sem "await" vale sempre "sim"
    const sem = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter((l) => /(?<!await )\b(confirmar|perguntar)\(/.test(l) && !/passa por confirmar\(\)/.test(l));
    assert.deepEqual(sem, [], f + ': falta o await');
  }
});

test('todas as telas do menu abrem sem erro, em janela grande e pequena', async (t) => {
  if (!tela) return t.skip('sem Edge/Chrome');
  const { pag, erros, caixas } = tela, telas = await pag.$$eval('.menu-item[data-tela]', (bs) => bs.map((b) => b.dataset.tela));
  assert.ok(telas.length > 15);
  for (const [w, h] of [[1500, 930], [1000, 700]]) {
    await pag.setViewportSize({ width: w, height: h });
    for (const x of telas) {
      await pag.evaluate((q) => irPara(q), x); await pag.waitForTimeout(120);
      const sobra = await pag.evaluate(() => { const m = document.querySelector('main'); return m.scrollWidth - m.clientWidth; });
      assert.ok(sobra <= 2, `${x} em ${w}px passa ${sobra}px para o lado`);
    }
  }
  await pag.setViewportSize({ width: 1500, height: 930 });
  assert.deepEqual(erros, []); assert.deepEqual(caixas, []);
});

test('Meus vídeos: busca sem acento, filtro, ordem e miniatura', async (t) => {
  if (!tela) return t.skip('sem Edge/Chrome');
  const { pag } = tela, nomes = () => pag.$$eval('#grade .cartao h3', (hs) => hs.map((h) => h.textContent));
  await pag.evaluate(() => irPara('lista')); await pag.waitForSelector('#grade .cartao');
  assert.deepEqual(await nomes(), ['Viagem', 'Aula de Inglês', 'Receita de bolo']);
  await pag.selectOption('#mv-ordem', 'nome'); assert.deepEqual(await nomes(), ['Aula de Inglês', 'Receita de bolo', 'Viagem']);
  await pag.fill('#mv-busca', 'ingles'); assert.deepEqual(await nomes(), ['Aula de Inglês']);
  await pag.fill('#mv-busca', ''); await pag.selectOption('#mv-status', 'pronto'); assert.deepEqual(await nomes(), ['Receita de bolo', 'Viagem']);
  await pag.selectOption('#mv-tipo', 'animado'); assert.deepEqual(await nomes(), ['Receita de bolo']);
  await pag.waitForFunction(() => document.querySelector('#grade .cartao-mini img')?.naturalWidth > 0);
  await pag.selectOption('#mv-status', 'erro'); await pag.click('#grade .ver-tr'); assert.equal((await nomes()).length, 3);
});

test('rascunho: volta depois de fechar e some depois de enviar', async (t) => {
  if (!tela) return t.skip('sem Edge/Chrome');
  const { pag, erros } = tela;
  await pag.evaluate(() => irPara('animado'));
  await pag.fill('#a-titulo', 'Meu rascunho'); await pag.fill('#a-roteiro', 'Assunto: rascunho de teste');
  await pag.click('#a-orientacao .opcao[data-v="horizontal"]'); await pag.click('#a-mais'); await pag.click('#a-duracao .chip[data-v="60"]');
  await pag.waitForTimeout(900); await pag.reload();
  await pag.waitForSelector('#tela-animado .rasc-aviso', { state: 'attached', timeout: 10_000 }); await pag.evaluate(() => irPara('animado'));
  assert.equal(await pag.inputValue('#a-titulo'), 'Meu rascunho'); assert.equal(await pag.inputValue('#a-roteiro'), 'Assunto: rascunho de teste');
  assert.equal(await pag.getAttribute('#a-orientacao .opcao.sel', 'data-v'), 'horizontal'); assert.equal(await pag.getAttribute('#a-duracao .chip.sel', 'data-v'), '60');
  await pag.click('#tela-animado .enviar'); await pag.waitForSelector('#tela-sucesso.ativa');
  const ped = lerJson(prog.projetos, 'video-meu-rascunho', 'pedido.json');
  assert.equal(ped.status, 'aguardando'); assert.equal(ped.duracao, '60'); assert.equal(ped.arquivos, undefined);
  assert.equal(await pag.evaluate(() => localStorage.getItem('volktra-rascunho-animado')), null);
  assert.deepEqual(erros, []);
});

test('Continuar envio: escolhe só o que falta', async (t) => {
  if (!tela) return t.skip('sem Edge/Chrome');
  const { pag, erros } = tela, A = Buffer.alloc(2000, 'a'), B = Buffer.alloc(2500, 'b');
  const { d } = await api(prog, '/api/projetos', { titulo: 'Parado', formato: 'somente-video', roteiro: 'x', arquivos: [{ tipo: 'video', nome: 'um.mp4', tamanho: 2000 }, { tipo: 'video', nome: 'dois.mp4', tamanho: 2500 }] });
  await fetch(`${prog.url}/api/projetos/${d.id}/arquivo?tipo=video&nome=um.mp4`, { method: 'PUT', body: A });
  await pag.evaluate(() => { irPara('lista'); limparFiltros(); return carregarLista(); });
  await pag.click('#grade .botao:has-text("Continuar envio")'); await pag.waitForSelector('.ev-lista li');
  assert.match(await pag.textContent('#ev-corpo'), /1 de 2 arquivos já chegaram/);
  await pag.setInputFiles('#ev-arquivos', { name: 'outro.mp4', mimeType: 'video/mp4', buffer: A }); assert.match(await pag.textContent('#ev-erro'), /outro\.mp4/);
  await pag.setInputFiles('#ev-arquivos', { name: 'dois.mp4', mimeType: 'video/mp4', buffer: B }); await pag.click('#ev-enviar');
  await pag.waitForSelector('#m-envio', { state: 'hidden' });
  assert.deepEqual([lerJson(prog.projetos, 'video-parado', 'pedido.json')].map((p) => [p.status, p.videos])[0], ['aguardando', ['um.mp4', 'dois.mp4']]);
  assert.deepEqual(erros, []);
});

test('avisos: Esc cancela, o botão leva o verbo e quem apaga fica vermelho', async (t) => {
  if (!tela) return t.skip('sem Edge/Chrome');
  const { pag } = tela, abrir = (f) => pag.evaluate((x) => { window._r = 'esperando'; (0, eval)(x).then((r) => { window._r = r; }); }, f);
  await abrir('confirmar("Apagar tudo?\\n\\nNão dá para desfazer.")'); await pag.waitForSelector('.aviso-app');
  assert.equal(await pag.textContent('.aviso-app .botao.perigo'), 'Apagar'); await pag.keyboard.press('Escape');
  assert.equal(await pag.evaluate(() => window._r), false);
  await abrir('perguntar("Nome?", "a")'); await pag.fill('.aviso-app .campo', 'novo'); await pag.keyboard.press('Enter');
  assert.equal(await pag.evaluate(() => window._r), 'novo');
});
