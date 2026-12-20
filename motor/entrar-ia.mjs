// =====================================================================================
// VolktraEditor — ENTRAR NA CONTA DA IA (o "Instalar VolktraEditor.command" chama depois de instalar a IA)
//   node motor\entrar-ia.mjs --ia <claude|codex|antigravity|gemini>     (sem --ia = a IA escolhida no programa)
// Já conectada: só avisa. Não conectada: abre o login da própria IA (navegador) nesta janela e confere de novo.
// Sai com 0 mesmo se não der para entrar (a instalação continua; o programa avisa depois).
// =====================================================================================
import { spawnSync } from 'node:child_process';
import './dependencias.mjs'; // acerta o PATH do Claude Code (instalado em ~/.local/bin)
import { IAS, adaptador, iaInstalada, conectadoIA, comandoEntrar, escolha } from '../interface/ias.mjs';

const i = process.argv.indexOf('--ia');
const ia = i > 0 && IAS.includes(process.argv[i + 1]) ? process.argv[i + 1] : escolha().ia;
const A = adaptador(ia);

if (!iaInstalada(ia)) {
  console.log(`  O ${A.nome} ainda não aparece neste computador. Feche esta janela, abra um terminal e digite  ${A.entrar}  para entrar na sua conta.`);
  process.exit(0);
}
if (conectadoIA(ia, { semCache: true }) === true) {
  console.log(`  O ${A.nome} já está conectado à sua conta.`);
  process.exit(0);
}

const cmd = comandoEntrar(ia);
console.log(`\n  Agora entre na sua ${A.conta}.`);
console.log('  Vai abrir uma página no navegador: entre na conta e autorize. Depois volte para esta janela.');
if (cmd === 'claude') console.log('  Quando o Claude Code abrir e você já tiver entrado, digite  /exit  para voltar para a instalação.');
if (ia === 'gemini') console.log('  Escolha "Login with Google". Quando terminar de entrar, digite  /quit  para voltar para a instalação.');
console.log('');
const [prog, ...args] = cmd.split(' ');
spawnSync(prog, args, { stdio: 'inherit', shell: true });

const v = conectadoIA(ia, { semCache: true });
if (v === true) console.log(`\n  [OK] ${A.nome} conectado à sua conta.`);
else if (v === false) {
  console.log(`\n  [AVISO] O ${A.nome} ainda não está conectado. Depois, abra um terminal e digite  ${cmd}  para entrar.`);
  if (ia === 'antigravity') console.log('  Se apareceu "Account verification is required": o Google quer confirmar a sua conta (telefone/idade).\n'
    + '  Abra o link que apareceu (troque &amp; por &) ou entre em myaccount.google.com, confirme e rode  agy login  de novo.');
}
else console.log(`\n  Se você entrou na conta, está tudo certo. Se não, abra um terminal depois e digite  ${cmd} .`);
process.exit(0);
