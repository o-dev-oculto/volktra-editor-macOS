// VolktraEditor — AVISO DO SISTEMA quando uma tarefa demorada termina (vídeo pronto ou parou com erro).
// Sai como notificação do macOS, mesmo com a janela minimizada ou fechada (motor/plataforma.mjs, notificar).
// Não aparece se o usuário está com a janela do programa na frente (a tela já mostra) nem se ele desligou a opção
// (janela "Acompanhar" → "Avisar quando terminar"; guardada em PASTA_APP/avisos.json). VOLKTRA_SEM_AVISOS=1 desliga (testes).
// O nome do arquivo e das funções é o mesmo da versão Windows (os três repositórios são espelhos).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PASTA_APP, notificar } from '../motor/plataforma.mjs';

const ARQ = path.join(PASTA_APP, 'avisos.json'), ICONE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'icone.png');
let naFrente = 0; // última vez que a janela do programa disse estar na frente
export const marcarFoco = (sim) => { naFrente = sim ? Date.now() : 0; };
export function avisosLigados() { try { return JSON.parse(fs.readFileSync(ARQ, 'utf8')).ligado !== false; } catch { return true; } }
export function ligarAvisos(sim) { fs.mkdirSync(PASTA_APP, { recursive: true }); fs.writeFileSync(ARQ, JSON.stringify({ ligado: !!sim })); }

export function avisarWindows(titulo, texto) {
  if (process.env.VOLKTRA_SEM_AVISOS === '1' || Date.now() - naFrente < 9000 || !avisosLigados()) return false;
  try { return notificar(String(titulo).slice(0, 120), String(texto).slice(0, 220), fs.existsSync(ICONE) ? ICONE : ''); } catch { return false; }
}
/** nome bonito do projeto (título do pedido) */
export function tituloDo(pasta) { try { return JSON.parse(fs.readFileSync(path.join(pasta, 'pedido.json'), 'utf8')).titulo || path.basename(pasta); } catch { return path.basename(pasta); } }
