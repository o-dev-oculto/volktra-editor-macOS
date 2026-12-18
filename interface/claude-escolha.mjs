// =====================================================================================
// VolktraEditor — MODELO e ESFORÇO do Claude (a escolha do usuário vale para TUDO que o app pede ao Claude)
// A tela manda a escolha (POST /api/claude/escolha) quando o usuário troca o seletor e ao abrir; o servidor guarda em
// projetos\claude-escolha.json (a atualização não mexe em projetos\). Todo "claude -p" do app pega os argumentos daqui:
// Editar agora, ajustes, cortes (inclusive as rodadas automáticas da live), estilos, roteiro, YouTube, mesclar atualização.
// =====================================================================================
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// apelidos do Claude Code (--model): sempre apontam para a versão mais nova de cada família ('' = padrão da conta)
export const MODELOS = {
  '': 'Padrão da conta',
  fable: 'Fable',
  opus: 'Opus — mais caprichado',
  sonnet: 'Sonnet — equilíbrio',
  haiku: 'Haiku — mais rápido, gasta menos',
};
// níveis do Claude Code (--effort) ('' = o padrão do modelo)
export const ESFORCOS = {
  '': 'Padrão do modelo',
  low: 'Baixo — mais rápido, gasta menos',
  medium: 'Médio',
  high: 'Alto',
  xhigh: 'Muito alto',
  max: 'Máximo — pensa mais, demora e gasta mais',
};

const ARQ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'projetos', 'claude-escolha.json');
const limpar = (d = {}) => ({
  modelo: Object.hasOwn(MODELOS, String(d.modelo ?? '')) ? String(d.modelo ?? '') : '',
  esforco: Object.hasOwn(ESFORCOS, String(d.esforco ?? '')) ? String(d.esforco ?? '') : '',
});

let atual = null;
export function escolha() {
  if (!atual) { try { atual = limpar(JSON.parse(fs.readFileSync(ARQ, 'utf8'))); } catch { atual = limpar(); } }
  return { ...atual };
}
export function salvarEscolha(d) {
  atual = limpar({ ...escolha(), ...d });
  try { fs.mkdirSync(path.dirname(ARQ), { recursive: true }); fs.writeFileSync(ARQ, JSON.stringify(atual, null, 1), 'utf8'); } catch {}
  return escolha();
}

// Claude Code antigo não conhece --effort (daria erro e nada rodaria): só passa se o "claude --help" mostrar a opção
let suporte = null;
export function esforcoSuportado() {
  if (suporte && (suporte.ok || Date.now() - suporte.em < 60_000)) return suporte.ok;
  const r = spawnSync('claude', ['--help'], { shell: true, encoding: 'utf8', windowsHide: true });
  suporte = { em: Date.now(), ok: /--effort\b/.test(r.stdout || '') };
  return suporte.ok;
}

/** modelo e esforço que valem para um pedido: o que veio no pedido ou, se vazio, a escolha guardada */
export function resolver(modelo = '', esforco = '') {
  const g = escolha();
  const m = Object.hasOwn(MODELOS, String(modelo || '')) && modelo ? String(modelo) : g.modelo;
  const e = Object.hasOwn(ESFORCOS, String(esforco || '')) && esforco ? String(esforco) : g.esforco;
  return { modelo: m, esforco: e };
}

/** argumentos do "claude -p" para o modelo e o esforço escolhidos */
export function argsModelo(modelo = '', esforco = '') {
  const r = resolver(modelo, esforco);
  return [...(r.modelo ? ['--model', r.modelo] : []), ...(r.esforco && esforcoSuportado() ? ['--effort', r.esforco] : [])];
}
