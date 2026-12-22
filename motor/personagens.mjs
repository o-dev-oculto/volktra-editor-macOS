// =====================================================================================
// VolktraEditor — VÁRIAS NARRAÇÕES (uma voz por personagem) para o vídeo animado de história
// O roteiro diz QUEM fala ("MARIA: Oi, João!"); cada personagem tem o seu áudio. Este script, sem IA paga e sem internet:
//   1. reconhece a fala de cada áudio (transcrever.mjs, Whisper local; guardado em trabalho\vozes\, só refaz o áudio que mudou)
//   2. compara com as falas do roteiro e acha onde começa e termina CADA fala em cada áudio (e de quem é o áudio, se veio trocado)
//   3. corta no silêncio e monta tudo NA ORDEM DO ROTEIRO, com as vozes no mesmo volume → narracao_montada.wav
//   4. grava o palavras.json já com o texto certo do roteiro e quem fala cada palavra ("q") → legenda na cor de cada um
// O resto do motor continua vendo UMA narração só ("narracao": "narracao_montada.wav").
//
// Uso (na pasta principal do VolktraEditor):
//   node motor\personagens.mjs --pasta video-NOME            monta (e mostra a lista das falas com o tempo)
//   node motor\personagens.mjs --pasta video-NOME --falas    só mostra a lista das falas já montadas
//
// De onde vem quem é quem (o primeiro que existir): "personagens" do edicao.json > do pedido.json > a pasta vozes\ do vídeo
//   "personagens": { "modo": "separadas", "lista": [{ "id": "maria", "nome": "Maria", "cor": "#FF5C8A", "arquivos": ["vozes/maria.mp3"] }] }
//     modo "separadas" = cada um com o(s) seu(s) áudio(s): um áudio com todas as falas dele, ou um por fala (a ordem tanto faz)
//     modo "juntas"    = UM áudio só com todo mundo ("narracao" do pedido/edicao): nada é cortado, só descobre quem fala cada parte
//     "semDono": ["vozes/x.mp3"] (ao lado da lista) = áudio que ninguém disse de quem é: descobre pela fala
//     "volume": 0.8 num personagem = mais baixo que os outros (padrão 1)
//   pasta vozes\ sem nada no pedido: vozes\maria.mp3, vozes\maria-02.mp3 ou vozes\maria\*.mp3 (nome que não bate = descobre pela fala)
// Falas: dialogo.txt (se existir) ou roteiro.txt, no formato  NOME: fala   (também NOME (triste): fala, **NOME:** fala, ou o nome
//   sozinho numa linha e a fala embaixo). Linha sem nome = continuação ou narrador; instrução de cena ("Na tela: ...") é ignorada.
//   (pausa) ou (pausa 2s) numa linha = silêncio ali. Fala terminada em "—" = interrompida (o próximo entra em cima).
// Ajustes no edicao.json: "pausaFalas": 0.25 (s entre falas) · "pausas": { "7": 1.5 } (silêncio antes da fala 7)
// Saída: narracao_montada.wav, palavras.json e falas.json ({ falas: [{ n, quem, nome, txt, t0, t1, arquivo, conferir }], faltando, avisos }).
// Código de saída: 0 = ok · 2 = faltam os áudios · 3 = o roteiro não diz quem fala (escreva o dialogo.txt e rode de novo) ·
//   4 = nenhuma fala do roteiro bateu com os áudios · 1 = erro
// =====================================================================================
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { exigirFfmpeg, resolverPasta } from './dependencias.mjs';

export const SAIDA_MONTADA = 'narracao_montada.wav';
const EXT_AUDIO = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.opus', '.flac', '.webm'];
const PAUSA_TROCA = 0.25;            // s entre falas de personagens diferentes (fora a sobra natural de cada corte)
const PAUSA_MESMO = 0.12;            // s entre falas seguidas do mesmo personagem
const LUFS_VOZ = -18;                // todas as vozes no mesmo volume (o vídeo inteiro vai a -14 LUFS no editar.mjs)

export const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const idDe = (nome) => semAcento(nome).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const normal = (w) => semAcento(w).replace(/[^a-z0-9]/g, '');
const ehNarrador = (nome) => /^(narrador|narradora|narracao|narrator|voz-em-off|off|voz-off)$/.test(idDe(nome));

// ------------------------------------------------------------------ o roteiro: quem fala o quê
// palavras que aparecem antes de ":" num roteiro e NÃO são personagem
const INSTRUCAO = /^(na tela|tela|cena|cenas|cenario|titulo|subtitulo|visual|imagem|imagens|video|som|sons|musica|trilha|efeito|efeitos|gancho|obs|observacao|observacoes|nota|roteiro|legenda|legenda do post|hashtags?|assunto|tema|final|chamada|chamada final|estilo|duracao|tempo|transicao|personagens?|elenco|vozes|acao|corte|camera|take|parte|bloco|ato|capitulo|descricao|cards?|lista|numero grande|numero|comparacao|grafico|tabela|alerta|pergunta|passo a passo|passo|texto|texto na tela|elemento 3d|moral|sinopse|formato|publico|tom|ideia)( \d+)?$|^(titulo|subtitulo|texto|lista|grafico|tabela|cards?|imagem|numero|comparacao|legenda|cena|chamada|efeito|musica|passo|elemento|pergunta|alerta|terminal|cenario) /;
const SO_DO_POST = /^(legenda|legenda do post|hashtags?|personagens?|elenco|vozes|sinopse|descricao)$/; // o que vem embaixo não é fala

const limparFala = (t) => String(t).replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/[*{}|~_#]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^["“”'']+|["“”'']+$/g, '').trim();
const pausaDe = (t) => { const m = semAcento(t).match(/[([]\s*(?:pausa|silencio)[^)\]\d]*(\d+(?:[.,]\d+)?)?[^)\]]*[)\]]/); return m ? Math.min(10, m[1] ? +m[1].replace(',', '.') : 1) : 0; };

/**
 * Lê o roteiro. personagens = [{ id, nome }] conhecidos (vazio = descobre pelos nomes antes de ":").
 * Volta [{ n, quem, nome, txt, pausa, candidatos, fraca }]: "fraca" = linha sem nome (só vira fala se alguém tiver gravado);
 * candidatos = de quem pode ser (narrador e/ou quem falava antes).
 */
export function lerDialogo(texto, personagens = []) {
  const conhecidos = new Map(personagens.map((p) => [p.id, p]));
  for (const p of personagens) if (!conhecidos.has(idDe(p.nome))) conhecidos.set(idDe(p.nome), p);
  const narrador = personagens.find((p) => ehNarrador(p.nome));
  const falas = []; let atual = null, vazia = true, fora = false, pausa = 0;
  const por = (o) => {
    const txt = limparFala(o.txt); const p = pausaDe(o.txt);
    if (!txt.split(/\s+/).some(normal)) { pausa += p; return; }
    falas.push({ ...o, txt, pausa }); pausa = p && /[)\]]\s*$/.test(String(o.txt).trim()) ? p : 0;
    if (p && !pausa) falas.at(-1).pausa += p;
  };
  for (const bruta of String(texto || '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    let l = bruta.replace(/\*\*|__/g, '').trim();
    if (!l) { vazia = true; if (fora === 'bloco') fora = false; continue; }
    l = l.replace(/^#+\s*/, '').replace(/^\[\s*\d+[:.]\d+[^\]]*\]\s*/, '').replace(/^\(\s*\d+[:.]\d+[^)]*\)\s*/, '').replace(/^(\d+[.)]|[-•–—*])\s+/, '').trim();
    if (!l) continue;
    if (/^([([]).*[)\]]$/.test(l) && !/[)\]].+[([]/.test(l)) { pausa += pausaDe(l); vazia = false; continue; } // (instrução de cena) ou (pausa)
    const m = l.match(/^([^:]{1,44}?)\s*:\s*(.*)$/) || (() => { const d = l.match(/^([^–—-]{1,40}?)\s+[–—-]\s+(.+)$/); return d && conhecidos.has(idDe(d[1].replace(/\(.*?\)/g, ''))) ? d : null; })();
    const nome = m ? m[1].replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/["“”*]/g, '').replace(/\s+/g, ' ').trim() : '', id = idDe(nome);
    const sozinho = !m && conhecidos.get(idDe(l.replace(/\([^)]*\)/g, ''))); // nome sozinho na linha, fala embaixo
    if (sozinho) { atual = sozinho; vazia = false; fora = false; continue; }
    if (m && conhecidos.has(id)) {
      if (fora === 'bloco') continue; // lista de personagens ("Maria: menina de 8 anos")
      atual = conhecidos.get(id); fora = false; vazia = false;
      if (m[2]) por({ quem: atual.id, nome: atual.nome, txt: m[2], candidatos: [atual.id] });
      continue;
    }
    const chave = semAcento(nome).replace(/[^a-z0-9 ]/g, '').trim();
    if (m && INSTRUCAO.test(chave)) { atual = null; vazia = false; fora = SO_DO_POST.test(chave) ? (/^(personagens?|elenco|vozes)$/.test(chave) ? 'bloco' : 'post') : false; continue; }
    if (fora) continue;
    // nome que ninguém anexou: só parece personagem (até 3 palavras, começa com maiúscula). Fica marcado, e também pode ser só uma frase com ":"
    const estranho = m && m[2] && nome.split(' ').length <= 3 && /^\p{Lu}/u.test(nome) ? nome : null;
    if (!personagens.length && estranho) { // descobrindo os personagens pelo próprio roteiro
      atual = { id, nome }; conhecidos.set(id, atual); vazia = false;
      por({ quem: id, nome, txt: m[2], candidatos: [id] }); continue;
    }
    const candidatos = [...new Set([...(vazia && narrador ? [narrador.id] : []), ...(atual ? [atual.id] : []), ...(narrador ? [narrador.id] : [])])];
    vazia = false;
    if (candidatos.length || estranho) por({ quem: candidatos[0] || null, nome: conhecidos.get(candidatos[0])?.nome || '', txt: l, candidatos, fraca: true, ...(estranho ? { estranho, txtEstranho: limparFala(m[2]) } : {}) });
  }
  falas.forEach((f, i) => { f.n = i + 1; });
  return falas;
}

/** os nomes que falam no roteiro (para montar a lista quando ninguém disse quem são) */
export function nomesNoRoteiro(texto) {
  const v = new Map(); for (const f of lerDialogo(texto)) if (!f.fraca && f.quem) { const x = v.get(f.quem) || { id: f.quem, nome: f.nome, falas: 0 }; x.falas++; v.set(f.quem, x); }
  return [...v.values()];
}

// ------------------------------------------------------------------ comparar o que foi falado com o que está escrito
function distancia(a, b) {
  let ant = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const l = [i]; for (let j = 1; j <= b.length; j++) l[j] = Math.min(ant[j] + 1, l[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); ant = l; }
  return ant[b.length];
}
function parecidas(a, b) {
  if (!a || !b) return 0; if (a === b) return 1;
  const M = Math.max(a.length, b.length); if (Math.abs(a.length - b.length) > M * 0.4) return 0;
  const s = 1 - distancia(a, b) / M; return s >= 0.6 ? s : 0;
}
/** alinhamento global em ordem. A, B = palavras normalizadas. Volta { pares: [[ia, ib, parecida]], pontos, iguais }
 *  (empate = fica com a ÚLTIMA vez que foi falado: quem erra e repete a frase quer a segunda) */
export function alinhar(A, B) {
  const n = A.length, m = B.length, VAO = -0.7;
  const voc = new Map(), idw = (w) => { let k = voc.get(w); if (k === undefined) voc.set(w, k = voc.size); return k; };
  const a = A.map(idw), b = B.map(idw), nomes = [...voc.keys()], N = nomes.length, mem = new Map();
  const nota = (x, y) => { const k = x * N + y; let v = mem.get(k); if (v === undefined) { const s = parecidas(nomes[x], nomes[y]); mem.set(k, v = s === 1 ? 2 : s ? 1 : -1); } return v; };
  const volta = new Uint8Array((n + 1) * (m + 1)); let ant = new Float32Array(m + 1), lin = new Float32Array(m + 1);
  for (let j = 1; j <= m; j++) { ant[j] = j * VAO; volta[j] = 2; }
  for (let i = 1; i <= n; i++) {
    lin[0] = i * VAO; volta[i * (m + 1)] = 1;
    for (let j = 1; j <= m; j++) {
      const d = ant[j - 1] + nota(a[i - 1], b[j - 1]), c = ant[j] + VAO, e = lin[j - 1] + VAO, mx = Math.max(d, c, e);
      lin[j] = mx; volta[i * (m + 1) + j] = d >= mx - 1e-4 ? 0 : e >= mx - 1e-4 ? 2 : 1;
    }
    [ant, lin] = [lin, ant];
  }
  const pares = []; let i = n, j = m, iguais = 0;
  while (i > 0 || j > 0) {
    const v = i === 0 ? 2 : j === 0 ? 1 : volta[i * (m + 1) + j];
    if (v === 0) { i--; j--; const p = nota(a[i], b[j]) > 0; if (p) iguais++; pares.push([i, j, p]); } else if (v === 1) i--; else j--;
  }
  return { pares: pares.reverse(), pontos: ant[m], iguais };
}

const palavrasDe = (txt) => { // palavra + pontuação solta junto ("—" sozinho gruda na palavra de antes)
  const out = []; for (const w of String(txt).split(/\s+/)) { if (!w) continue; if (normal(w)) out.push(w); else if (out.length) out[out.length - 1] += /^[—–-]$/.test(w) ? ' ' + w : w; }
  return out;
};

/**
 * Para UM personagem (ou o áudio com todos): em que parte dos áudios está cada fala.
 * A = [{ w, t0, t1, f (nº do arquivo) }] na ordem; falas = as dele, na ordem do roteiro.
 * Volta { achadas: Map(n → { itens: [índices de A], toks: [{ w, a }], conferir }), faltando: [fala], sobras: [{ itens, motivo }], pontos }
 */
export function acharFalas(A, falas, { juntas = false } = {}) {
  const S = []; falas.forEach((f, k) => palavrasDe(f.txt).forEach((w) => S.push({ w, k })));
  const { pares, pontos } = alinhar(A.map((x) => normal(x.w)), S.map((x) => normal(x.w)));
  const deA = new Array(A.length).fill(null), deS = new Array(S.length).fill(null), total = falas.map(() => 0), bons = falas.map(() => 0);
  S.forEach((s) => total[s.k]++);
  for (const [i, j, bom] of pares) { deA[i] = { j, bom }; deS[j] = i; if (bom) bons[S[j].k]++; }
  const aceita = falas.map((f, k) => (f.fraca ? bons[k] / total[k] >= 0.6 : bons[k] / total[k] >= 0.35 || (total[k] <= 2 && bons[k] >= 1)));
  const dono = A.map((_, i) => (deA[i] && aceita[S[deA[i].j].k] ? S[deA[i].j].k : null));
  // uma palavra solta "igual" no meio de outra fala não puxa a fala: o dono tem que andar para a frente
  const forcadas = new Set(), foraDoRoteiro = new Set(), sobras = [];
  // palavra que completa a fala vizinha ("...precisa ajudar" / "Isso, vamos ajudar!" sem áudio) é dela, não da que está faltando
  const completa = (i, k, passo) => {
    const js = S.map((x, j) => (x.k === k ? j : -1)).filter((j) => j >= 0); if (passo < 0) js.reverse();
    let u = -1; js.forEach((j, x) => { if (deS[j] !== null && dono[deS[j]] === k) u = x; }); // a última palavra já achada desse lado
    const j = js[u + 1]; if (j === undefined || parecidas(normal(A[i].w), normal(S[j].w)) < 0.75) return false;
    if (deA[i]) deS[deA[i].j] = null;
    if (deS[j] !== null) deA[deS[j]] = null;
    deA[i] = { j, bom: true }; deS[j] = i; dono[i] = k; bons[k]++; return true;
  };
  for (let i = 1; i < A.length; i++) if (dono[i] === null && dono[i - 1] !== null) completa(i, dono[i - 1], 1);
  for (let i = A.length - 2; i >= 0; i--) if (dono[i] === null && dono[i + 1] !== null) completa(i, dono[i + 1], -1);
  for (let i = 0; i < A.length; i++) {
    if (dono[i] !== null) continue;
    let z = i; while (z + 1 < A.length && dono[z + 1] === null) z++;
    const p = i ? dono[i - 1] : null, q = z + 1 < A.length ? dono[z + 1] : null, idx = Array.from({ length: z - i + 1 }, (_, k) => i + k);
    const fim = z;
    if (p !== null && p === q) { idx.forEach((k) => { dono[k] = p; }); i = fim; continue; } // palavra a mais no meio da fala
    // falas escritas que não foram achadas ENTRE a de antes e a de depois: é aqui que elas estão (o Whisper é que entendeu errado)
    const faltam = falas.map((f, k) => k).filter((k) => !aceita[k] && !falas[k].fraca && k > (p ?? -1) && k < (q ?? falas.length));
    if (faltam.length) {
      const cortes = idx.slice(1).map((k) => ({ k, vao: A[k].f !== A[k - 1].f ? 99 : A[k].t0 - A[k - 1].t1 })).filter((c) => c.vao > 0.3).sort((x, y) => y.vao - x.vao).slice(0, faltam.length - 1).map((c) => c.k).sort((x, y) => x - y);
      let g = 0; for (const k of idx) { if (cortes.includes(k)) g++; dono[k] = faltam[g]; }
      for (let x = 0; x <= g; x++) { aceita[faltam[x]] = true; forcadas.add(faltam[x]); }
      i = fim; continue;
    }
    const txt = idx.map((k) => A[k].w).join(' ').trim();
    const parteDe = (k) => { if (k === null) return 0; const T = palavrasDe(falas[k].txt).map(normal), R = idx.map((x) => normal(A[x].w)); return R.length ? alinhar(R, T).iguais / R.length : 0; };
    if (juntas) { idx.forEach((k) => { dono[k] = p ?? q; if (idx.length > 2) foraDoRoteiro.add(k); }); i = fim; continue; }
    if (idx.length >= 2 && Math.max(parteDe(p), parteDe(q)) >= 0.6) { sobras.push({ itens: idx, txt, motivo: 'repetida' }); i = fim; continue; }
    // poucas palavras coladas numa fala = o reconhecimento quebrou uma palavra; o resto é improviso: fica junto da fala de antes (e avisa)
    const alvo = p === null ? q : q === null ? p : A[i].f !== A[i - 1].f ? q : A[fim].f !== A[fim + 1].f ? p : A[i].t0 - A[i - 1].t1 <= A[fim + 1].t0 - A[fim].t1 ? p : q;
    if (alvo === null) sobras.push({ itens: idx, txt, motivo: 'fora' });
    else { idx.forEach((k) => { dono[k] = alvo; if (idx.length > 2) foraDoRoteiro.add(k); }); if (idx.length > 2) sobras.push({ itens: idx, txt, motivo: 'improviso', junto: falas[alvo].n }); }
    i = fim;
  }
  const achadas = new Map();
  falas.forEach((f, k) => {
    if (!aceita[k]) return;
    const itens = A.map((_, i) => i).filter((i) => dono[i] === k); if (!itens.length) return;
    // texto da legenda = o do ROTEIRO, no tempo falado; o que o usuário falou a mais entra como o Whisper ouviu
    const toks = [];
    if (forcadas.has(k)) palavrasDe(f.txt).forEach((w) => toks.push({ w, a: null }));
    else {
      const js = S.map((s, j) => (s.k === k ? j : -1)).filter((j) => j >= 0), usados = new Set(js.map((j) => deS[j]).filter((x) => x !== null && dono[x] === k));
      const extras = itens.filter((i) => !usados.has(i));
      const emenda = (i) => [deA[i - 1], deA[i + 1]].some((d) => d && !d.bom) || js.some((j) => deS[j] === null && (deS[j - 1] === i - 1 || deS[j + 1] === i + 1)); // vizinha de palavra trocada = palavra quebrada em duas
      let e = 0;
      for (const j of js) {
        const a = usados.has(deS[j]) ? deS[j] : null;
        if (a !== null) while (e < extras.length && extras[e] < a) { const x = extras[e++]; if (foraDoRoteiro.has(x) || !emenda(x)) toks.push({ w: A[x].w, a: x }); }
        toks.push({ w: S[j].w, a });
      }
      while (e < extras.length) { const x = extras[e++]; if (foraDoRoteiro.has(x) || !emenda(x)) toks.push({ w: A[x].w, a: x }); }
    }
    achadas.set(f.n, { itens, toks, conferir: forcadas.has(k) || bons[k] / total[k] < 0.5 });
  });
  return { achadas, faltando: falas.filter((f) => !f.fraca && !achadas.has(f.n)), sobras, pontos };
}

/** tempo de cada palavra da legenda: as reconhecidas têm o delas; as outras se espalham entre as vizinhas (pelo tamanho) */
export function temposDasPalavras(toks, tempoDe, ini, fim) {
  const T = toks.map((k) => (k.a === null ? null : tempoDe(k.a)));
  for (let i = 0; i < T.length; i++) {
    if (T[i]) continue;
    let z = i; while (z + 1 < T.length && !T[z + 1]) z++;
    let a = i ? T[i - 1][1] : ini, b = z + 1 < T.length ? T[z + 1][0] : fim;
    if (b - a < 0.08 * (z - i + 1)) { // não sobrou espaço: divide com a palavra de antes (ou a de depois)
      if (i) { const v = T[i - 1], m = v[0] + (v[1] - v[0]) / (z - i + 2); a = m; v[1] = m; } else if (T[z + 1]) { const v = T[z + 1], m = v[1] - (v[1] - v[0]) / (z - i + 2); b = m; v[0] = m; }
    }
    const pesos = toks.slice(i, z + 1).map((k) => k.w.length + 1), soma = pesos.reduce((s, x) => s + x, 0); let t = a;
    for (let k = i; k <= z; k++) { const d = Math.max(0.02, (b - a) * pesos[k - i] / soma); T[k] = [t, t + d]; t += d; }
    i = z;
  }
  let ant = ini;
  return toks.map((k, i) => { const t0 = Math.min(fim - 0.02, Math.max(ant, T[i][0], ini)), t1 = Math.min(fim, Math.max(t0 + 0.02, T[i][1])); ant = t0; return { w: k.w, t0: +t0.toFixed(3), t1: +t1.toFixed(3) }; })
    .map((p, i, l) => ({ ...p, t1: l[i + 1] ? Math.max(p.t0, Math.min(p.t1, l[i + 1].t0)) : p.t1 }));
}

// ------------------------------------------------------------------ onde cortar (no silêncio entre uma fala e outra)
const Q = 0.01; // quadros de 10 ms
export function energia(pcm, sr) {
  const n = Math.round(sr * Q), q = Math.floor(pcm.length / n), db = new Float32Array(q);
  for (let i = 0; i < q; i++) { let s = 0; for (let k = i * n; k < (i + 1) * n; k++) s += pcm[k] * pcm[k]; db[i] = Math.max(-80, 10 * Math.log10(s / n + 1e-9)); }
  const o = Float32Array.from(db).sort(), pct = (p) => o[Math.min(o.length - 1, Math.floor(o.length * p))] ?? -80;
  const chao = pct(0.1), alto = pct(0.95);
  return { db, limiar: Math.min(alto - 12, chao + Math.max(6, (alto - chao) * 0.35)), dur: pcm.length / sr };
}
const mudo = (E, i) => E.db[i] < E.limiar;
/** corte entre duas palavras do mesmo arquivo (antes/depois podem ser null = começo/fim do arquivo) → { fim, inicio } em s */
export function corte(E, antes, depois) {
  const N = E.db.length, s = (i) => i * Q;
  if (!antes || !depois) { // ponta do arquivo: o primeiro (último) som de verdade, sem perder um "Ah!" que o Whisper não ouviu
    const passo = depois ? 1 : -1; let i = depois ? 0 : N - 1, seg = 0;
    for (; i >= 0 && i < N; i += passo) { seg = mudo(E, i) ? 0 : seg + 1; if (seg >= 8) break; }
    if (depois) { const t = seg >= 8 ? s(i - 7) : 0; return { inicio: Math.max(0, (depois.t0 - t > 1.5 ? procura(E, Math.max(0, depois.t0 - 1.5), depois.t0 + 0.25).b : t) - 0.06) }; }
    const t = seg >= 8 ? s(i + 8) : E.dur; return { fim: Math.min(E.dur, (t - antes.t1 > 1.5 ? procura(E, antes.t1 - 0.25, antes.t1 + 1.5).a : t) + 0.15) };
  }
  let lo = Math.max((antes.t0 + antes.t1) / 2, antes.t1 - 0.25), hi = Math.min((depois.t0 + depois.t1) / 2, depois.t0 + 0.25);
  if (hi - lo < 0.04) { const m = (lo + hi) / 2; lo = m - 0.1; hi = m + 0.1; }
  const { a, b } = procura(E, lo, hi);
  return b - a > 0.21 ? { fim: a + 0.15, inicio: b - 0.06 } : { fim: a + (b - a) * 0.7, inicio: a + (b - a) * 0.7 };
}
/** o maior silêncio entre lo e hi (esticado até as pontas dele); sem silêncio: o ponto mais baixo */
function procura(E, lo, hi) {
  const N = E.db.length, i0 = Math.max(0, Math.floor(lo / Q)), i1 = Math.min(N - 1, Math.ceil(hi / Q));
  let melhor = null, ini = -1, minimo = i0;
  for (let i = i0; i <= i1 + 1; i++) {
    if (i <= i1 && E.db[i] < E.db[minimo]) minimo = i;
    if (i <= i1 && mudo(E, i)) { if (ini < 0) ini = i; } else if (ini >= 0) { if (!melhor || i - ini > melhor[1] - melhor[0]) melhor = [ini, i]; ini = -1; }
  }
  if (!melhor || melhor[1] - melhor[0] < 4) return { a: minimo * Q, b: minimo * Q };
  let [a, b] = melhor; while (a > 0 && mudo(E, a - 1)) a--; while (b < N && mudo(E, b)) b++;
  return { a: a * Q, b: b * Q };
}

// ------------------------------------------------------------------ quem é quem (edicao.json > pedido.json > pasta vozes\)
const lerJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } };
export function lerPersonagens(pasta) {
  const cfg = lerJson(path.join(pasta, 'edicao.json')) || {}, pedido = lerJson(path.join(pasta, 'pedido.json')) || {};
  const lerTxt = (n) => { try { return fs.readFileSync(path.join(pasta, n), 'utf8'); } catch { return ''; } };
  const dialogo = lerTxt('dialogo.txt'), texto = dialogo.trim() ? dialogo : lerTxt('roteiro.txt') || String(pedido.roteiro || '');
  const c = [cfg.personagens, pedido.personagens].find((x) => x?.lista?.length);
  let lista, modo = c?.modo === 'juntas' ? 'juntas' : 'separadas'; const semDono = [];
  if (c) { lista = c.lista.map((p) => ({ ...p, id: p.id || idDe(p.nome), nome: p.nome || p.id, arquivos: [].concat(p.arquivos || []) })); semDono.push(...(c.semDono || [])); }
  else {
    lista = nomesNoRoteiro(texto).map(({ id, nome }) => ({ id, nome, arquivos: [] }));
    const V = path.join(pasta, 'vozes'), ehAudio = (n) => EXT_AUDIO.includes(path.extname(n).toLowerCase());
    const donoDe = (n) => { const x = idDe(n); return lista.filter((p) => x === p.id || x.startsWith(p.id + '-') || x.endsWith('-' + p.id)).sort((a, b) => b.id.length - a.id.length)[0]; };
    for (const d of fs.existsSync(V) ? fs.readdirSync(V, { withFileTypes: true }) : []) {
      const arqs = d.isDirectory() ? fs.readdirSync(path.join(V, d.name)).filter(ehAudio).map((n) => `vozes/${d.name}/${n}`) : ehAudio(d.name) ? [`vozes/${d.name}`] : [];
      const p = donoDe(d.isDirectory() ? d.name : path.parse(d.name).name);
      (p ? p.arquivos : semDono).push(...arqs);
    }
    if (!lista.some((p) => p.arquivos.length) && !semDono.length) modo = 'juntas';
  }
  const narracao = modo === 'juntas' ? [cfg.narracao, pedido.narracao].find((n) => n && n !== SAIDA_MONTADA) || null : null;
  return { cfg, pedido, texto, lista, modo, semDono, narracao };
}

/** "naFala": N na cena = ela entra junto com a fala N (0,15 s antes). Um "t" escrito vale mais. Volta [{ i, n }] das que não existem */
export function prenderNasFalas(cenas, falas, narrIni = 0.25) {
  const ruins = [];
  cenas.forEach((c, i) => {
    if (!c || c.naFala == null || c.t != null) return;
    const f = (falas || []).find((x) => x.n === +c.naFala);
    if (!f) ruins.push({ i, n: c.naFala }); else c.t = i === 0 && f === falas[0] ? 0 : +Math.max(0, f.t0 + narrIni - 0.15).toFixed(3);
  });
  return ruins;
}

// ------------------------------------------------------------------ programa
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) principal();

function principal() {
  const MOTOR = path.dirname(fileURLToPath(import.meta.url)), FFMPEG = exigirFfmpeg();
  const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
  const PASTA = resolverPasta(arg('pasta', '.')), TRAB = path.join(PASTA, 'trabalho', 'vozes');
  const sair = (cod, msg) => { console.log(msg); process.exit(cod); };
  if (process.argv.includes('--falas')) { const f = lerJson(path.join(PASTA, 'falas.json')); if (!f) sair(2, 'Ainda não montei as falas deste vídeo (rode sem o --falas).'); mostrar(f, PASTA); process.exit(0); }
  const { cfg, texto, lista, modo, semDono, narracao } = lerPersonagens(PASTA);
  const SR = 48000, avisos = [], T = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

  // ---- os áudios
  const arquivos = []; const novoArq = (rel, quem) => { if (fs.existsSync(path.join(PASTA, rel))) arquivos.push({ rel, quem }); else avisos.push(`Não achei o áudio ${rel}.`); };
  if (modo === 'juntas') { if (narracao) novoArq(narracao, null); } else { for (const p of lista) for (const a of p.arquivos) novoArq(a, p.id); for (const a of semDono) novoArq(a, null); }
  if (!arquivos.length) sair(2, avisos.concat('Faltam os áudios dos personagens: "personagens" no pedido.json/edicao.json ou arquivos na pasta vozes\\ do vídeo.').join('\n'));

  const falas = lerDialogo(texto, lista);
  if (!falas.some((f) => !f.fraca)) sair(3, 'O roteiro não diz quem fala cada parte. Escreva o dialogo.txt na pasta do vídeo, uma fala por linha ("NOME: fala"), com os nomes: ' + (lista.map((p) => p.nome).join(', ') || '(os personagens da história)') + '. Depois rode de novo.');

  // ---- ler os áudios e reconhecer a fala (tudo de uma vez: o Whisper carrega uma vez só)
  fs.mkdirSync(TRAB, { recursive: true });
  const ff = (args, input) => spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { input, maxBuffer: 1 << 28, windowsHide: true });
  const pcmDe = (rel, sr) => { // arquivo temporário (um áudio longo não cabe na saída do processo)
    const tmp = path.join(TRAB, 'leitura.s16'), r = ff(['-i', path.join(PASTA, rel), '-vn', '-ac', '1', '-ar', String(sr), '-f', 's16le', tmp]);
    if (r.status !== 0) sair(1, `Não consegui ler o áudio ${rel}: ${String(r.stderr).trim().split('\n').at(-1)}`);
    const b = fs.readFileSync(tmp); fs.rmSync(tmp, { force: true }); return new Int16Array(b.buffer, b.byteOffset, Math.floor(b.length / 2));
  };
  for (const a of arquivos) { const st = fs.statSync(path.join(PASTA, a.rel)); a.cache = path.join(TRAB, crypto.createHash('md5').update([a.rel, st.size, Math.round(st.mtimeMs)].join('|')).digest('hex').slice(0, 12) + '.json'); a.palavras = lerJson(a.cache)?.palavras; }
  const novos = arquivos.filter((a) => !a.palavras);
  if (novos.length) {
    console.log(`Reconhecendo a fala de ${novos.length} áudio(s)${novos.length < arquivos.length ? ` (os outros ${arquivos.length - novos.length} já estavam prontos)` : ''}...`);
    // um áudio só, com 2 s de silêncio entre um e outro. Mesmos áudios = mesmo arquivo (a transcrição continua de onde parou)
    const chave = crypto.createHash('md5').update(novos.map((a) => a.cache).join('|')).digest('hex').slice(0, 8), junto = path.join(TRAB, `juntos-${chave}.wav`), mapa = junto.replace(/wav$/, 'json');
    let partes = fs.existsSync(junto) ? lerJson(mapa) : null;
    if (!partes) {
      const pedacos = []; let t = 0; partes = [];
      for (const a of novos) { const p = pcmDe(a.rel, 16000); partes.push([t, t + p.length / 16000]); pedacos.push(Buffer.from(p.buffer, p.byteOffset, p.byteLength), Buffer.alloc(2 * 16000 * 2)); t += p.length / 16000 + 2; }
      const bruto = junto + '.s16'; fs.writeFileSync(bruto, Buffer.concat(pedacos));
      if (ff(['-f', 's16le', '-ar', '16000', '-ac', '1', '-i', bruto, junto]).status !== 0) sair(1, 'Não consegui preparar os áudios para reconhecer a fala.');
      fs.rmSync(bruto, { force: true }); fs.writeFileSync(mapa, JSON.stringify(partes));
    }
    const saida = path.join(TRAB, 'reconhecido.json');
    const r = spawnSync(process.execPath, [path.join(MOTOR, 'transcrever.mjs'), '--pasta', PASTA, '--video', path.relative(PASTA, junto), '--saida', saida], { stdio: 'inherit', windowsHide: true });
    if (r.status !== 0) sair(1, 'O reconhecimento da fala parou. Rode de novo: continua de onde parou.');
    const todas = lerJson(saida)?.palavras || [];
    novos.forEach((a, k) => {
      // o FIM da palavra diz de que áudio ela é: o Whisper estica a 1ª palavra para trás, por cima do silêncio (e do áudio anterior)
      const [ini, fim] = partes[k], prox = partes[k + 1]?.[0] ?? Infinity;
      a.palavras = todas.filter((p) => p.t1 - 0.05 >= ini && p.t1 - 0.05 < prox).map((p) => ({ w: p.w, t0: +Math.max(0, p.t0 - ini).toFixed(3), t1: +Math.min(fim - ini, Math.max(0.02, p.t1 - ini)).toFixed(3) }));
      fs.writeFileSync(a.cache, JSON.stringify({ arquivo: a.rel, palavras: a.palavras }));
    });
    for (const f of [junto, mapa, saida]) fs.rmSync(f, { force: true });
  }

  const nomeDe = (id) => lista.find((p) => p.id === id)?.nome || id;
  const prontas = new Map(); // n → { quem, partes: [{ arq, de, ate }], palavras: [...] relativas, conferir }
  let duracao = 0, saidaNarracao = SAIDA_MONTADA; const palavras = [], falasOut = [], faltando = new Map();

  if (modo === 'juntas') {
    // ---------------------------------------------- um áudio só com todos: nada é cortado, só descobre quem fala cada palavra
    const A = arquivos[0].palavras.map((p) => ({ ...p, f: 0 }));
    const { achadas, faltando: falta } = acharFalas(A, falas, { juntas: true });
    for (const f of falta) faltando.set(f.n, f);
    // linha sem nome colada na fala de alguém: com um áudio só não dá para ouvir de quem é
    for (const f of falas) if (f.fraca && f.candidatos.length > 1 && achadas.has(f.n)) avisos.push(`A fala ${f.n} ("${f.txt.slice(0, 50)}") está sem nome no roteiro: contei como ${nomeDe(f.quem)}. Se não for, escreva o nome antes dela.`);
    duracao = durar(FFMPEG, path.join(PASTA, arquivos[0].rel)); saidaNarracao = arquivos[0].rel;
    for (const f of falas) {
      const x = achadas.get(f.n); if (!x) continue;
      const ini = A[x.itens[0]].t0, fim = A[x.itens.at(-1)].t1, ps = temposDasPalavras(x.toks, (i) => [A[i].t0, A[i].t1], ini, fim).map((p) => ({ ...p, q: f.quem }));
      palavras.push(...ps); falasOut.push({ n: f.n, quem: f.quem, nome: nomeDe(f.quem), txt: f.txt, t0: ini, t1: fim, arquivo: arquivos[0].rel, ...(x.conferir ? { conferir: true } : {}) });
    }
  } else {
    // ---------------------------------------------- cada personagem com o(s) seu(s) áudio(s)
    for (const a of arquivos) {
      a.pcm = Float32Array.from(pcmDe(a.rel, SR), (x) => x / 32768); a.E = energia(a.pcm, SR);
      const som = (p) => { let n = 0, t = 0; for (let i = Math.floor(p.t0 / Q); i <= Math.min(a.E.db.length - 1, p.t1 / Q); i++) { t++; if (!mudo(a.E, i)) n++; } return t && n / t >= 0.15; };
      a.palavras = a.palavras.filter(som); // palavra "ouvida" no silêncio = invenção do Whisper
      const x0 = corte(a.E, null, { t0: 0, t1: 0 }).inicio, x1 = corte(a.E, { t0: a.E.dur, t1: a.E.dur }, null).fim;
      a.n = a.palavras.length; a.som = a.E.db.some((_, i) => !mudo(a.E, i)) ? [x0, x1] : null; // onde tem voz (mesmo quando o Whisper não entende: "Hã?")
    }
    // de quem é cada áudio? Confere pela FALA: anexado no personagem errado (ou sem dono) vai para o certo
    const textoDe = (id) => falas.filter((f) => f.quem === id || f.candidatos?.includes(id)).flatMap((f) => palavrasDe(f.txt).map(normal));
    const roteiros = new Map(lista.map((p) => [p.id, textoDe(p.id)]));
    for (const a of arquivos) {
      const W = a.palavras.map((p) => normal(p.w)), nota = new Map(lista.map((p) => [p.id, W.length && roteiros.get(p.id).length ? alinhar(W, roteiros.get(p.id)).iguais / W.length : 0]));
      const [melhor, m] = [...nota].sort((x, y) => y[1] - x[1])[0] || [null, 0];
      if (a.quem === null) { if (m >= 0.5) { a.quem = melhor; console.log(`   ${a.rel}: é a voz de ${nomeDe(melhor)} (pela fala)`); } else avisos.push(`Não descobri de quem é o áudio ${a.rel}: a fala dele não está no roteiro.`); }
      else if (a.n >= 3 && nota.get(a.quem) < 0.45 && m > 0.7) { avisos.push(`O áudio ${a.rel} estava em ${nomeDe(a.quem)}, mas a fala é de ${nomeDe(melhor)}: usei como ${nomeDe(melhor)}.`); a.quem = melhor; }
    }
    for (const p of lista) {
      const meus = arquivos.filter((a) => a.quem === p.id), minhas = falas.filter((f) => f.quem === p.id || f.candidatos?.includes(p.id));
      if (!minhas.length) { if (meus.length) avisos.push(`${p.nome} tem áudio, mas nenhuma fala no roteiro com o nome dele.`); continue; }
      if (!meus.length) { for (const f of minhas) if (!f.fraca) faltando.set(f.n, f); continue; }
      // vários áudios: na ordem enviada, na ordem dos nomes ou na ordem em que aparecem no roteiro (a que mais bate)
      const onde = new Map(meus.map((a) => { const r = alinhar(a.palavras.map((x) => normal(x.w)), roteiros.get(p.id)).pares.filter((x) => x[2]); return [a, r.length ? r[Math.floor(r.length / 2)][1] : Infinity]; }));
      // áudio curto que não bateu com nada ("Hã?", "Ah!"): fica para as falas que sobrarem sem áudio
      const orfaos = meus.filter((a) => onde.get(a) === Infinity), bons = meus.filter((a) => !orfaos.includes(a));
      const ordens = [bons, [...bons].sort((x, y) => x.rel.localeCompare(y.rel, 'pt-BR', { numeric: true })), [...bons].sort((x, y) => onde.get(x) - onde.get(y))];
      let melhor = null;
      for (const o of bons.length > 1 ? ordens : [bons]) { const A = o.flatMap((a, f) => a.palavras.map((x) => ({ ...x, f }))), r = acharFalas(A, minhas); if (!melhor || r.pontos > melhor.r.pontos + 0.01) melhor = { o, A, r }; }
      const { o, A, r } = melhor;
      for (const [n, x] of r.achadas) {
        const f = falas[n - 1]; if (prontas.has(n) && !(f.quem === p.id)) continue; // linha sem nome: vale quem o roteiro indica primeiro
        const partes = [];
        x.itens.forEach((i, k) => { const ant = x.itens[k - 1]; if (k && A[ant].f === A[i].f && i === ant + 1) { partes.at(-1).z = i; return; } partes.push({ i, z: i }); });
        for (const q of partes) {
          const a = o[A[q.i].f], viz = (k) => (A[k] && A[k].f === A[q.i].f ? A[k] : null);
          q.arq = a; q.de = corte(a.E, viz(q.i - 1), A[q.i]).inicio; q.ate = corte(a.E, A[q.z], viz(q.z + 1)).fim; if (q.ate <= q.de) q.ate = Math.min(a.E.dur, q.de + 0.2);
        }
        const dur = partes.reduce((s, q) => s + q.ate - q.de, 0);
        const tempoDe = (i) => { let t = 0; for (const q of partes) { if (i >= q.i && i <= q.z) return [t + Math.max(0, Math.min(q.ate, A[i].t0) - q.de), t + Math.max(0.02, Math.min(q.ate, A[i].t1) - q.de)]; t += q.ate - q.de; } return [0, 0.02]; };
        prontas.set(n, { quem: p.id, partes, dur, palavras: temposDasPalavras(x.toks, tempoDe, 0.04, Math.max(0.1, dur - 0.12)), conferir: x.conferir });
      }
      const vagas = [...r.faltando];
      for (const a of orfaos) {
        const seg = a.som ? a.som[1] - a.som[0] : 0, k = a.n <= 3 && seg ? vagas.map((f, i) => [Math.abs(Math.log(seg / (0.25 + f.txt.length * 0.065))), i]).sort((x, y) => x[0] - y[0])[0] : null;
        if (!k || k[0] > 1.4) { avisos.push(!seg ? `O áudio ${a.rel} está em silêncio.` : `Não achei no roteiro a fala do áudio ${a.rel} (${p.nome}): ficou de fora${a.n ? ` ("${a.palavras.map((x) => x.w).join(' ').slice(0, 70)}")` : ''}.`); continue; }
        const [f] = vagas.splice(k[1], 1);
        prontas.set(f.n, { quem: p.id, partes: [{ arq: a, de: a.som[0], ate: a.som[1] }], dur: seg, palavras: temposDasPalavras(palavrasDe(f.txt).map((w) => ({ w, a: null })), null, 0.04, Math.max(0.1, seg - 0.12)), conferir: true });
      }
      for (const f of vagas) faltando.set(f.n, f);
      for (const s of r.sobras) avisos.push(s.motivo === 'repetida' ? `${p.nome} repetiu uma parte ("${s.txt.slice(0, 70)}"): ficou só uma vez.`
        : s.motivo === 'improviso' ? `${p.nome} falou algo que não está no roteiro ("${s.txt.slice(0, 70)}"): ficou junto da fala ${s.junto}.` : `No áudio de ${p.nome} tem uma parte que não está no roteiro e ficou de fora: "${s.txt.slice(0, 70)}".`);
    }
    if (!prontas.size) sair(4, 'Nenhuma fala do roteiro bateu com os áudios. Confira se o roteiro é o mesmo texto que foi gravado.\n' + avisos.join('\n'));

    // ---- volume: todas as vozes na mesma altura (áudio curto demais para medir usa a média do personagem)
    for (const a of arquivos) { let s = 0, n = 0; a.E.db.forEach((d) => { if (d >= a.E.limiar) { s += 10 ** (d / 10); n++; } }); a.potencia = n ? s / n : 0; a.fala = n * Q; const lufs = a.fala >= 3 ? medirLufs(FFMPEG, path.join(PASTA, a.rel)) : null; a.lufs = lufs ?? 10 * Math.log10(a.potencia + 1e-9) - 0.7; }
    for (const p of lista) {
      const meus = arquivos.filter((a) => a.quem === p.id), tempo = meus.reduce((s, a) => s + a.fala, 0) || 1;
      const media = 10 * Math.log10(meus.reduce((s, a) => s + 10 ** (a.lufs / 10) * a.fala, 0) / tempo + 1e-9), vol = Number.isFinite(+p.volume) && p.volume != null && p.volume !== '' ? Math.max(0, Math.min(3, +p.volume)) : 1;
      for (const a of meus) a.ganho = 10 ** (Math.min(30, LUFS_VOZ - (a.fala >= 3 ? a.lufs : media)) / 20) * vol;
    }
    // ---- montar na ordem do roteiro
    const PAUSA = Number.isFinite(+cfg.pausaFalas) && cfg.pausaFalas != null ? Math.max(0, +cfg.pausaFalas) : null, FADE = Math.round(0.008 * SR), plano = []; let t = 0.05, ant = null;
    for (const f of falas) {
      const x = prontas.get(f.n); if (!x) continue;
      if (ant) t += ant.interrompida && !f.pausa ? 0 : (PAUSA ?? (ant.quem === x.quem ? PAUSA_MESMO : PAUSA_TROCA)) + (/(…|\.\.\.)$/.test(ant.txt) ? 0.3 : 0);
      t += f.pausa || 0; const ex = cfg.pausas?.[f.n]; if (Number.isFinite(+ex) && ex != null) t += Math.max(0, +ex);
      plano.push({ t, x });
      palavras.push(...x.palavras.map((p) => ({ w: p.w, t0: +(p.t0 + t).toFixed(3), t1: +(p.t1 + t).toFixed(3), q: x.quem })));
      falasOut.push({ n: f.n, quem: x.quem, nome: nomeDe(x.quem), txt: f.txt, t0: +t.toFixed(3), t1: +(t + x.dur).toFixed(3), arquivo: x.partes[0].arq.rel, de: +x.partes[0].de.toFixed(2), ate: +x.partes.at(-1).ate.toFixed(2), ...(x.conferir ? { conferir: true } : {}) });
      t += x.dur; ant = { quem: x.quem, txt: f.txt, interrompida: /[—–]$/.test(f.txt) };
    }
    duracao = t + 0.1;
    const mix = new Float32Array(Math.ceil(duracao * SR));
    for (const { t: em, x } of plano) {
      let pos = Math.round(em * SR);
      for (const q of x.partes) {
        const a = Math.round(q.de * SR), n = Math.min(Math.round((q.ate - q.de) * SR), q.arq.pcm.length - a);
        for (let k = 0; k < n && pos + k < mix.length; k++) mix[pos + k] += q.arq.pcm[a + k] * q.arq.ganho * Math.min(1, k / FADE, (n - k) / FADE);
        pos += n;
      }
    }
    const bruto = path.join(TRAB, 'mix.f32'), pronto = path.join(TRAB, 'mix.wav');
    fs.writeFileSync(bruto, Buffer.from(mix.buffer));
    const r = ff(['-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', bruto, '-af', 'alimiter=limit=0.89:attack=3:release=60:level=false', '-c:a', 'pcm_s16le', pronto]);
    fs.rmSync(bruto, { force: true });
    if (r.status !== 0) sair(1, 'Não consegui gravar a narração montada: ' + String(r.stderr).trim());
    try { fs.renameSync(pronto, path.join(PASTA, SAIDA_MONTADA)); } catch { sair(1, `O ${SAIDA_MONTADA} está aberto em outro programa. Feche e rode de novo.`); }
  }

  if (!falasOut.length) sair(4, 'Nenhuma fala do roteiro bateu com o áudio. Confira se o roteiro é o mesmo texto que foi gravado.');
  // ---- quem fala no roteiro e não tem voz
  const semVoz = new Map(); for (const f of falas) if (f.estranho && !falasOut.some((x) => x.n === f.n)) semVoz.set(f.estranho, (semVoz.get(f.estranho) || 0) + 1);
  for (const [nome, q] of semVoz) avisos.push(`${nome} fala no roteiro (${q} ${q === 1 ? 'vez' : 'vezes'}), mas não está na lista de personagens.`);
  const faltam = [...faltando.values()].filter((f) => !falasOut.some((x) => x.n === f.n)).sort((a, b) => a.n - b.n);
  const personagens = Object.fromEntries(lista.map((p) => [p.id, { nome: p.nome, ...(p.cor ? { cor: p.cor } : {}), ...(ehNarrador(p.nome) ? { narrador: true } : {}) }]));
  const out = { narracao: saidaNarracao, modo, duracao: +duracao.toFixed(3), personagens, falas: falasOut, faltando: faltam.map((f) => ({ n: f.n, quem: f.quem, nome: nomeDe(f.quem), txt: f.txt })), avisos };
  fs.writeFileSync(path.join(PASTA, 'falas.json'), JSON.stringify(out, null, 1));
  fs.writeFileSync(path.join(PASTA, 'palavras.json'), JSON.stringify({ duracao: +duracao.toFixed(3), origem: 'personagens', texto: palavras.map((p) => p.w).join(' '), personagens, palavras }, null, 1));
  mostrar(out, PASTA);
  console.log(`Pronto: ${saidaNarracao} (${T(duracao)}), palavras.json e falas.json. No edicao.json: "narracao": "${saidaNarracao}".`);
}

function mostrar(f, pasta) {
  const ini = (lerJson(path.join(pasta, 'edicao.json')) || {}).narracaoInicio ?? 0.25, T = (s) => `${Math.floor((s + ini) / 60)}:${((s + ini) % 60).toFixed(1).padStart(4, '0')}`;
  console.log(`\n${f.falas.length} falas (tempo no VÍDEO, já com o narracaoInicio de ${ini} s):`);
  for (const x of f.falas) console.log(`${String(x.n).padStart(3)}. ${T(x.t0)}–${T(x.t1)}  ${x.nome}: ${x.txt}${x.conferir ? '   [CONFERIR: o áudio não bate bem com o texto]' : ''}`);
  for (const x of f.faltando) console.log(`FALTA o áudio da fala ${x.n} — ${x.nome}: ${x.txt}`);
  for (const a of f.avisos) console.log('Aviso: ' + a);
}
function durar(FFMPEG, arq) { const m = String(spawnSync(FFMPEG, ['-hide_banner', '-i', arq], { windowsHide: true }).stderr).match(/Duration: (\d+):(\d+):([\d.]+)/); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0; }
function medirLufs(FFMPEG, arq) { // em mono, como vai ser montado
  const m = [...String(spawnSync(FFMPEG, ['-hide_banner', '-nostats', '-i', arq, '-vn', '-af', 'aformat=channel_layouts=mono,ebur128=framelog=quiet', '-f', 'null', '-'], { windowsHide: true, maxBuffer: 1 << 26 }).stderr).matchAll(/I:\s+(-?[\d.]+) LUFS/g)].at(-1);
  return m && +m[1] > -65 ? +m[1] : null;
}
