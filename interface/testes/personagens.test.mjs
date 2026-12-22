// Vídeo animado com várias vozes: roteiro com quem fala, separação das falas, montagem na ordem e envio dos áudios.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { abrirPrograma, api, abrirTela, ffmpeg, gravar, lerJson } from './apoio.mjs';
import { lerDialogo, nomesNoRoteiro, acharFalas, prenderNasFalas } from '../../motor/personagens.mjs';

let prog;
before(async () => { prog = await abrirPrograma(); });
after(() => prog?.fechar());
const LISTA = [{ id: 'narrador', nome: 'Narrador' }, { id: 'maria', nome: 'Maria' }, { id: 'joao', nome: 'João' }];
const fala = (txt, passo = 0.4, ini = 0) => txt.split(' ').map((w, i) => ({ w, t0: ini + i * passo, t1: ini + i * passo + passo * 0.8, f: 0 }));

test('roteiro: nomes com acento, negrito e emoção; instrução de cena e texto do post não são fala', () => {
  const r = 'Título: A caverna\nPersonagens:\n- Maria: menina\n\nNa tela: montanha\nNARRADOR: Era uma vez.\n**MARIA:** Oi, João!\nJOÃO (com medo): Vamos embora?\n(pausa 2s)\nMARIA: Não.\n\nLEGENDA DO POST:\nUma história linda';
  assert.deepEqual(lerDialogo(r, LISTA).map((f) => [f.quem, f.txt, f.pausa]), [['narrador', 'Era uma vez.', 0], ['maria', 'Oi, João!', 0], ['joao', 'Vamos embora?', 0], ['maria', 'Não.', 2]]);
  assert.deepEqual(nomesNoRoteiro(r).map((p) => [p.id, p.falas]), [['narrador', 1], ['maria', 2], ['joao', 1]]);
  // os botões prontos do roteiro ("+ Título", "+ Lista"...) não viram personagem
  const html = fs.readFileSync(new URL('../publico/index.html', import.meta.url), 'utf8'), bloco = html.slice(html.indexOf('data-roteiro="a-roteiro"'), html.indexOf('id="a-roteiro"') > html.indexOf('data-roteiro="a-roteiro"') ? html.indexOf('id="a-roteiro"') : undefined).split('</div>')[0];
  const chips = [...bloco.matchAll(/data-txt="([^"]*)"/g)].map((m) => m[1].replace(/&quot;/g, '"').replace(/___/g, 'alguma coisa')).filter((x) => !/^NARRADOR/.test(x));
  assert.ok(chips.length > 5); assert.deepEqual(nomesNoRoteiro(chips.join('\n')), []);
});

test('falas: texto do roteiro, frase repetida fica a última, palavra final não vai para a fala que falta', () => {
  const falas = lerDialogo('MARIA: Eu não tenho medo de nada.\nMARIA: Vamos entrar agora!', LISTA);
  const A = fala('Eu não tenho medo de nada Eu não tenho medo de nada vamos entra agora'), r = acharFalas(A, falas);
  assert.equal(r.achadas.get(1).itens[0], 6); assert.equal(r.sobras[0].motivo, 'repetida');
  assert.deepEqual(r.achadas.get(2).toks.map((t) => t.w), ['Vamos', 'entrar', 'agora!']);
  const b = lerDialogo('JOÃO: Então a gente precisa ajudar.\nMARIA: Isso, vamos ajudar!\nMARIA: Fim da história.', LISTA);
  const x = acharFalas(fala('Então a gente precisa ajudar fim da história'), b, { juntas: true });
  assert.deepEqual(x.achadas.get(1).itens, [0, 1, 2, 3, 4]); assert.deepEqual(x.faltando.map((f) => f.n), [2]);
});

test('cena presa a uma fala: "naFala" vira tempo, "t" escrito vale mais, fala que não existe é apontada', () => {
  const cenas = [{ naFala: 1 }, { naFala: 2 }, { naFala: 2, t: 9 }, { naFala: 8 }];
  assert.deepEqual(prenderNasFalas(cenas, [{ n: 1, t0: 0.05 }, { n: 2, t0: 3 }], 0.25), [{ i: 3, n: 8 }]);
  assert.deepEqual(cenas.map((c) => c.t), [0, 3.1, 9, undefined]);
});

// "vozes" de tom puro (uma palavra = um bipe) com a fala já reconhecida guardada: testa o corte e a montagem sem o Whisper
function voz(P, rel, hz, palavras, volume) {
  const arq = path.join(P, rel), fim = palavras.at(-1).t1 + 0.8; fs.mkdirSync(path.dirname(arq), { recursive: true });
  const liga = palavras.map((p) => `between(t,${p.t0},${p.t1})`).join('+');
  assert.equal(spawnSync(ffmpeg, ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=${hz}:duration=${fim}:sample_rate=48000`, '-af', `volume='${volume}*(${liga})':eval=frame`, arq], { windowsHide: true }).status, 0);
  const st = fs.statSync(arq), nome = crypto.createHash('md5').update([rel, st.size, Math.round(st.mtimeMs)].join('|')).digest('hex').slice(0, 12);
  gravar(path.join(P, 'trabalho', 'vozes', nome + '.json'), { arquivo: rel, palavras });
}
test('montagem: ordem do roteiro, quem fala cada palavra, áudio trocado e fala sem áudio', () => {
  const P = path.join(prog.projetos, 'video-vozes');
  fs.mkdirSync(P, { recursive: true });
  fs.writeFileSync(path.join(P, 'roteiro.txt'), 'MARIA: Você ouviu esse barulho?\nJOÃO: Acho melhor voltar para casa.\nMARIA: Vamos entrar na caverna.\nJOÃO: Socorro meu amigo!');
  gravar(path.join(P, 'pedido.json'), { titulo: 'vozes', id: 'vozes', formato: 'animado', tipo: 'animado', fala: 'narracao', videos: [], status: 'aguardando', criadoEm: new Date().toISOString(), personagens: { modo: 'separadas', lista: [{ id: 'maria', nome: 'Maria', cor: '#FF5C8A', arquivos: ['vozes/a.wav'] }, { id: 'joao', nome: 'João', cor: '#00D1FF', arquivos: [] }], semDono: ['vozes/b.wav'] } });
  voz(P, 'vozes/a.wav', 300, [...fala('você ouviu esse barulho', 0.4, 0.5), ...fala('vamos entrar na caverna', 0.4, 4)], 0.9);
  voz(P, 'vozes/b.wav', 900, fala('acho melhor voltar para casa', 0.4, 0.5), 0.05);
  const r = spawnSync(process.execPath, ['motor/personagens.mjs', '--pasta', 'video-vozes'], { cwd: prog.raiz, encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const f = lerJson(P, 'falas.json'), pal = lerJson(P, 'palavras.json');
  assert.deepEqual(f.falas.map((x) => [x.n, x.quem]), [[1, 'maria'], [2, 'joao'], [3, 'maria']]); assert.deepEqual(f.faltando.map((x) => x.n), [4]);
  assert.deepEqual(pal.palavras.map((p) => p.q[0]).join(''), 'mmmmjjjjjmmmm'); assert.equal(pal.palavras[3].w, 'barulho?'); assert.equal(pal.origem, 'personagens');
  assert.ok(pal.palavras.every((p, i, l) => p.t1 > p.t0 && (!i || p.t0 >= l[i - 1].t0)));
  // o áudio tem a voz certa em cada fala, e as duas no mesmo volume (a do João foi gravada bem mais baixa)
  const b = spawnSync(ffmpeg, ['-loglevel', 'error', '-i', path.join(P, f.narracao), '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { windowsHide: true, maxBuffer: 1 << 26 }).stdout, s = new Int16Array(b.buffer, b.byteOffset, b.length >> 1);
  const meio = f.falas.map((x) => { const p = pal.palavras.find((y) => y.t0 >= x.t0), t = s.subarray(Math.round((p.t0 + 0.05) * 8000), Math.round((p.t0 + 0.25) * 8000)); let z = 0, e = 0; t.forEach((v, i) => { if (i && (v >= 0) !== (t[i - 1] >= 0)) z++; e += v * v; }); return { hz: z / 0.4, db: 10 * Math.log10(e / t.length + 1) }; });
  [300, 900, 300].forEach((hz, i) => assert.ok(Math.abs(meio[i].hz - hz) < 40, `fala ${i + 1}: ${meio[i].hz} Hz`));
  assert.ok(Math.abs(meio[0].db - meio[1].db) < 7, `volumes: ${meio[0].db} e ${meio[1].db}`);
  // o transcrever.mjs não passa por cima (perderia quem fala)
  const t = spawnSync(process.execPath, ['motor/transcrever.mjs', '--pasta', 'video-vozes'], { cwd: prog.raiz, encoding: 'utf8', windowsHide: true });
  assert.equal(t.status, 0); assert.equal(lerJson(P, 'palavras.json').origem, 'personagens');
});

test('roteiro sem nomes sai com código 3', () => {
  const P = path.join(prog.projetos, 'video-semnome');
  fs.mkdirSync(P, { recursive: true }); fs.writeFileSync(path.join(P, 'roteiro.txt'), 'era uma vez uma menina\nela foi na caverna');
  gravar(path.join(P, 'pedido.json'), { personagens: { modo: 'separadas', lista: [{ id: 'maria', nome: 'Maria', arquivos: ['vozes/a.wav'] }] } });
  voz(P, 'vozes/a.wav', 300, fala('era uma vez'), 0.5);
  assert.equal(spawnSync(process.execPath, ['motor/personagens.mjs', '--pasta', 'video-semnome'], { cwd: prog.raiz, windowsHide: true }).status, 3);
});

test('tela: acha os personagens no roteiro, separa os áudios pelo nome e o pedido sai com cada um no seu', async (t) => {
  const D = path.join(prog.projetos, '..', 'audios'), P = path.join(prog.projetos, 'video-historia-na-tela');
  const arq = (n, hz) => { const f = path.join(D, n); fs.mkdirSync(D, { recursive: true }); spawnSync(ffmpeg, ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=${hz}:duration=1`, f], { windowsHide: true }); return f; };
  const tela = await abrirTela(prog); if (!tela) return t.skip('sem Edge nem Chrome');
  const { nav, pag, erros } = tela;
  try {
    await pag.evaluate(() => irPara('animado'));
    await pag.fill('#a-titulo', 'Historia na tela'); await pag.fill('#a-roteiro', 'NARRADOR: Era uma vez.\nMARIA: Oi!\nJOÃO: Vamos?');
    await pag.click('#a-fala .opcao[data-v="personagens"]'); await pag.waitForSelector('.vz-pers');
    assert.deepEqual(await pag.$$eval('.vz-pers .vz-topo .campo', (l) => l.map((e) => e.value)), ['NARRADOR', 'MARIA', 'JOÃO']);
    assert.match(await pag.$eval('#tela-animado .falta-dica', (e) => e.textContent), /Anexe os áudios/);
    await (await pag.$$('#a-bloco-vozes input[type=file]')).at(-1).setInputFiles([arq('joao.wav', 300), arq('maria-01.wav', 400), arq('gravacao 7.wav', 500)]);
    await pag.waitForFunction(() => document.querySelectorAll('.vz-soltos .arquivo').length === 1);
    await pag.check('.vz-nomes'); await pag.click('#tela-animado .enviar');
    for (let i = 0; i < 40 && !(fs.existsSync(path.join(P, 'pedido.json')) && lerJson(P, 'pedido.json').status === 'aguardando'); i++) await pag.waitForTimeout(250);
  } finally { await nav.close(); }
  const ped = lerJson(P, 'pedido.json');
  assert.equal(ped.status, 'aguardando'); assert.equal(ped.fala, 'narracao'); assert.equal(ped.legenda.nomes, true);
  assert.deepEqual(ped.personagens.lista.map((p) => [p.id, p.arquivos]), [['narrador', []], ['maria', ['vozes/maria-01.wav']], ['joao', ['vozes/joao.wav']]]);
  assert.deepEqual(ped.personagens.semDono, ['vozes/gravacao 7.wav']); assert.deepEqual(fs.readdirSync(path.join(P, 'vozes')).length, 3);
  assert.deepEqual(erros, []);
});

test('Editar agora: o programa monta as vozes antes e a IA recebe a narração pronta e o que faltou', async () => {
  // IA de mentira: só guarda o pedido que recebeu
  const bin = path.join(prog.projetos, '..', 'ia-falsa'), pedidoIA = path.join(bin, 'pedido.txt'), PATH = process.env.PATH; fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'ia.cjs'), `if (process.argv.includes('--version')) { console.log('9.9.9 (Claude Code)'); process.exit(0); }
let t = ''; process.stdin.on('data', (b) => t += b).on('end', () => { if (process.argv.includes('-p')) require('fs').writeFileSync(${JSON.stringify(pedidoIA)}, t); console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'ok' })); });`);
  fs.writeFileSync(path.join(bin, 'claude.cmd'), `@"${process.execPath}" "%~dp0ia.cjs" %*\r\n`);
  fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/ia.cjs" "$@"\n`, { mode: 0o755 });
  process.env.PATH = bin + path.delimiter + PATH;
  const p2 = await abrirPrograma(); process.env.PATH = PATH;
  try {
    const P = path.join(p2.projetos, 'video-vozes'); fs.cpSync(path.join(prog.projetos, 'video-vozes'), P, { recursive: true, preserveTimestamps: true });
    for (const n of ['falas.json', 'palavras.json', 'narracao_montada.wav']) fs.rmSync(path.join(P, n));
    const r = await api(p2, '/api/projetos/vozes/editar', {}); assert.ok(r.status < 300, JSON.stringify(r.d));
    for (let i = 0; i < 100 && !fs.existsSync(pedidoIA); i++) await new Promise((ok) => setTimeout(ok, 200));
    const txt = fs.readFileSync(pedidoIA, 'utf8');
    assert.match(txt, /VÁRIAS VOZES/); assert.match(txt, /"narracao": "narracao_montada\.wav"/); assert.match(txt, /falta o áudio da fala 4, João: «Socorro meu amigo!»/); assert.doesNotMatch(txt, /A FALA JÁ FOI RECONHECIDA/);
    assert.ok(fs.existsSync(path.join(P, 'narracao_montada.wav')));
  } finally { await p2.fechar(); }
});
