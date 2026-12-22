// =====================================================================================
// VolktraEditor — CONSERTAR (o botão "Consertar o VolktraEditor" chama pela oficina.mjs; também roda no terminal)
//   node motor/consertar.mjs [--so-se-faltar]      --so-se-faltar = só reinstala as bibliotecas se faltar alguma
// 1. desfaz uma atualização que parou no meio  2. reinstala as bibliotecas  3. confere a instalação (instalar.mjs: fontes, modelos
// de fala, atalho...). Não mexe em projetos, sons, fontes, contas nem marcas. Precisa do programa FECHADO.
// =====================================================================================
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { RAIZ, etapa, falha, faltamBibliotecas, reinstalarBibliotecas } from './bibliotecas.mjs';
import { recuperar, marcarBibliotecasOk } from './atualizar.mjs';

function consertar() {
  recuperar();
  etapa('bibliotecas');
  if (!process.argv.includes('--so-se-faltar') || faltamBibliotecas().length) {
    const r = reinstalarBibliotecas();
    if (!r.ok) { console.log(r.motivo); falha(r.motivo); return 1; }
  }
  marcarBibliotecasOk();
  etapa('conferir');
  const c = spawnSync(process.execPath, [path.join(RAIZ, 'motor', 'instalar.mjs')], { cwd: RAIZ, stdio: 'inherit', windowsHide: true });
  if (c.status !== 0) { falha('As bibliotecas estão certas, mas a conferência ainda achou um problema: veja em Saúde do programa.'); return 1; }
  return 0;
}
process.exitCode = consertar();
