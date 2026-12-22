// =====================================================================================
// VolktraEditor — BIBLIOTECAS (node_modules): conferir e reinstalar sem deixar o programa pior do que estava
// Só Node puro: funciona mesmo com as bibliotecas quebradas. Usado pelo consertar.mjs, atualizar.mjs, oficina.mjs e pela tela Saúde.
// Reinstalar: a pasta atual vira node_modules-antigo, roda o "npm ci" e só então a antiga é apagada. Falhou (sem internet,
// antivírus...) → a antiga volta para o lugar. Precisa do programa FECHADO (trocar biblioteca em uso quebra o que está rodando).
// =====================================================================================
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lerJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

// recados para a oficina (motor/oficina.mjs), que mostra as etapas na tela. No terminal não aparecem.
const NA_OFICINA = process.env.VOLKTRA_OFICINA === '1';
// (writeSync: sai na hora, mesmo com um spawnSync logo depois ou o processo terminando)
export const etapa = (id) => { if (NA_OFICINA) fs.writeSync(1, `@@ETAPA ${id}\n`); };
export const falha = (texto) => { if (NA_OFICINA) fs.writeSync(1, `@@FALHA ${String(texto).replace(/\s+/g, ' ').trim()}\n`); };

/** bibliotecas que faltam ou estão na versão errada → [nomes] (vazio = tudo certo). Rápido: só olha arquivos. */
export function faltamBibliotecas(raiz = RAIZ) {
  const deps = lerJson(path.join(raiz, 'package.json'))?.dependencies || {};
  const nm = path.join(raiz, 'node_modules');
  const faltam = Object.entries(deps).filter(([n, v]) => {
    const tem = lerJson(path.join(nm, ...n.split('/'), 'package.json'))?.version;
    return !tem || (/^\d/.test(v) && tem !== v);
  }).map(([n]) => n);
  // o ffmpeg é baixado por um script depois da biblioteca: ela pode existir sem ele
  const exe = path.join(nm, 'ffmpeg-static', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  if (deps['ffmpeg-static'] && !faltam.includes('ffmpeg-static') && !(fs.existsSync(exe) && fs.statSync(exe).size > 1e6)) faltam.push('ffmpeg');
  return faltam;
}

const pausa = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/** troca o nome da pasta; arquivo ainda aberto (programa acabando de fechar, antivírus) = tenta por ~15 s */
function renomear(de, para) {
  for (let i = 0; ; i++) {
    try { fs.renameSync(de, para); return; } catch (e) { if (i >= 14 || !['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY'].includes(e.code)) throw e; pausa(1000); }
  }
}
const apagar = (p) => fs.rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 });

/** roda o "npm ci" → { ok, motivo } (motivo pronto para mostrar ao usuário) */
export function reinstalarBibliotecas(raiz = RAIZ, log = console.log) {
  const nm = path.join(raiz, 'node_modules'), antigo = path.join(raiz, 'node_modules-antigo');
  // sobrou de um conserto interrompido (PC desligado no meio): fica com a pasta que estiver inteira
  if (fs.existsSync(antigo)) {
    try {
      if (fs.existsSync(nm) && !faltamBibliotecas(raiz).length) apagar(antigo);
      else { apagar(nm); renomear(antigo, nm); }
    } catch (e) { return { ok: false, motivo: `Tem um arquivo das bibliotecas aberto em outro programa (${e.code || e.message}). Reinicie o computador e tente de novo.` }; }
  }
  log('Conferindo a internet...');
  const rede = spawnSync(process.execPath, ['-e', "fetch('https://registry.npmjs.org/-/ping',{signal:AbortSignal.timeout(10000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"], { windowsHide: true });
  if (rede.status !== 0) return { ok: false, motivo: 'Sem internet (ou o antivírus/firewall bloqueou registry.npmjs.org). As bibliotecas ficaram como estavam.' };

  const tinha = fs.existsSync(nm);
  if (tinha) try { renomear(nm, antigo); } catch (e) { return { ok: false, motivo: `Tem um arquivo das bibliotecas aberto em outro programa (${e.code || e.message}). Feche o VolktraEditor e os terminais abertos, ou reinicie o computador, e tente de novo.` }; }
  log('Baixando e instalando. Pode levar alguns minutos...');
  const env = { ...process.env, PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH || ''}` };
  const comando = fs.existsSync(path.join(raiz, 'package-lock.json')) ? 'ci' : 'install';
  const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', [comando, '--prefer-offline', '--no-audit', '--no-fund', '--loglevel=error'],
    { cwd: raiz, stdio: 'inherit', shell: true, windowsHide: true, env });
  const faltam = faltamBibliotecas(raiz);
  if (r.status === 0 && !faltam.length) {
    try { apagar(antigo); } catch {} // algum arquivo preso: some no próximo conserto
    log('Bibliotecas instaladas.');
    return { ok: true, motivo: '' };
  }
  const oque = faltam.length ? `faltou ${faltam.join(', ')}` : `o npm saiu com erro ${r.status}`;
  if (tinha) {
    try { apagar(nm); renomear(antigo, nm); log('Não deu certo: as bibliotecas de antes voltaram para o lugar.'); }
    catch (e) { log(`Não consegui devolver as bibliotecas de antes: ${e.message}`); }
  }
  return { ok: false, motivo: `Não consegui instalar as bibliotecas (${oque}). Confira a internet e o antivírus e tente de novo.` };
}

// node motor/bibliotecas.mjs            → diz o que falta
// node motor/bibliotecas.mjs --instalar → instala (o "Instalar VolktraEditor.command" usa; já está tudo certo = não faz nada)
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const faltam = faltamBibliotecas();
  if (!faltam.length) console.log('  As bibliotecas já estão instaladas.');
  else if (process.argv.includes('--instalar')) { const r = reinstalarBibliotecas(); if (!r.ok) { console.log('\n  ' + r.motivo); process.exitCode = 1; } }
  else { console.log('  Faltam: ' + faltam.join(', ')); process.exitCode = 1; }
}
