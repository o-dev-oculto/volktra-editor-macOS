// =====================================================================================
// VolktraEditor — CONFERE A INSTALAÇÃO (roda no "Instalar VolktraEditor.command", no "Consertar" e depois de atualizar)
// Também serve para diagnosticar: node motor/instalar.mjs
//   --sem-modelos   não baixa os modelos do Whisper (1ª instalação: as boas-vindas do programa baixam com barra de progresso)
// Confere: Node, bibliotecas, ffmpeg, placa de vídeo (codificador), navegador, fontes do sistema (Arial Black/Impact),
// modelos do Whisper (baixa se faltar) e o Claude Code. Sai com erro se faltar algo obrigatório.
// =====================================================================================
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { RAIZ, PASTA_CLAUDE, ffmpeg, playwright, carregarWhisper, temWhisper, apagarModelo, ERRO_MODELO_QUEBRADO } from './dependencias.mjs';
import { PASTA_FONTES, FONTE_PADRAO } from './fontes.mjs';
import { sincronizarFontes } from './premium.mjs';
import { MAC, LINUX, WINDOWS, NOME_SO, NPX, CANAIS_NAVEGADOR, codecsVideo, nomePlaca, acharFonteSistema, pastasFontesSistema, EXE_CLAUDE, PASTA_CLAUDE as PASTA_CLAUDE_SO, atalho } from './plataforma.mjs';

const ok = (t) => console.log(`  [OK]    ${t}`);
const aviso = (t) => { console.log(`  [AVISO] ${t}`); avisos.push(t); };
const falha = (t) => { console.log(`  [ERRO]  ${t}`); erros.push(t); };
const erros = [], avisos = [];
const etapa = (t) => console.log(`\n${t}`);

// ------------------------------------------------------------------ 1. Node
etapa('1. Node.js');
const maior = +process.versions.node.split('.')[0];
if (maior >= 20) ok(`Node ${process.versions.node}`); else falha(`Node ${process.versions.node} é antigo: instale o Node.js LTS (20 ou mais novo) em nodejs.org`);
// área YouTube: banco local no SQLite que vem dentro do Node (node:sqlite, Node 22.13+)
try { await import('node:sqlite'); ok('SQLite do Node (área YouTube)'); }
catch { aviso(`A área YouTube precisa do Node 22.13 ou mais novo (este é o ${process.versions.node}). O resto funciona. Para atualizar: ${MAC ? 'brew upgrade node (ou baixe o LTS em nodejs.org)' : LINUX ? 'baixe o LTS em nodejs.org' : 'winget upgrade OpenJS.NodeJS.LTS'}`); }
if (MAC) {
  const v = spawnSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).stdout?.trim();
  ok(`macOS ${v || ''} · ${process.arch === 'arm64' ? 'chip Apple (M1/M2/M3/M4)' : 'processador Intel'}`.replace(/\s+·/, ' ·'));
  if (v && +v.split('.')[0] < 11) aviso(`macOS ${v} é antigo: o VolktraEditor precisa do macOS 11 (Big Sur) ou mais novo.`);
} else if (!WINDOWS && !LINUX) aviso(`Sistema ${NOME_SO} não testado: algumas partes podem não funcionar.`);

// ------------------------------------------------------------------ 2. ffmpeg + codificador da placa de vídeo
etapa('2. ffmpeg e placa de vídeo');
let FF = null;
try {
  FF = ffmpeg();
  const v = spawnSync(FF, ['-version']);
  if (v.status === 0) ok(`ffmpeg ${String(v.stdout).match(/version (\S+?)(-|\s)/)?.[1] || ''}`.trim()); else { falha('O ffmpeg não abriu.'); FF = null; }
} catch (e) { falha(e.message); }
if (FF) {
  // a mesma lista que os scripts usam (Mac: VideoToolbox); x264 é o "pelo processador"
  const placas = codecsVideo([['h264_nvenc'], ['h264_qsv'], ['h264_amf'], ['libx264']]).filter(([c]) => c !== 'libx264');
  const achou = placas.find(([c, ...op]) => spawnSync(FF, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=1080x1920:d=0.2:r=30', '-c:v', c, ...op, '-pix_fmt', 'yuv420p', '-f', 'null', '-']).status === 0)?.[0];
  if (achou) ok(`Vídeo será codificado pela placa: ${nomePlaca(achou)}`);
  else aviso('Nenhuma placa de vídeo compatível: os vídeos saem pelo processador (x264). Funciona, mas é mais lento.');
}

// ------------------------------------------------------------------ 3. navegador (Edge ou Chrome) para os vídeos tutorial
etapa('3. Navegador (desenha os vídeos animados e tutoriais)');
{
  const pw = playwright();
  const tentar = async () => {
    for (const channel of CANAIS_NAVEGADOR) {
      try { const b = await pw.chromium.launch({ channel, headless: true }); await b.close(); return channel === undefined ? 'chromium' : channel; } catch {}
    }
    return null;
  };
  let aberto = await tentar();
  if (!aberto && !WINDOWS) {
    // sem Chrome/Edge: baixa o Chromium do próprio Playwright (~150 MB, fica fora da pasta do programa)
    console.log('  Não achei o Chrome nem o Edge: baixando o Chromium (só na primeira vez, ~150 MB)...');
    spawnSync(NPX, ['playwright', 'install', 'chromium'], { cwd: RAIZ, stdio: 'inherit' });
    aberto = await tentar();
  }
  if (aberto) ok({ msedge: 'Microsoft Edge', chrome: 'Google Chrome', chromium: 'Chromium (do Playwright)' }[aberto]);
  else aviso(`Não achei o Chrome nem o Edge. Os vídeos animados e tutoriais precisam de um deles${MAC ? ' (instale o Google Chrome)' : ''}.`);
  // three.js (elementos 3D do vídeo animado)
  if (fs.existsSync(path.join(RAIZ, 'node_modules', 'three', 'build', 'three.module.js'))) ok('three.js (elementos 3D)');
  else aviso('Falta o three.js: os vídeos animados com 3D não vão funcionar. No programa: Saúde do programa › Consertar o VolktraEditor.');
}

// ------------------------------------------------------------------ 4. fontes do sistema (não vêm no pacote: são da Microsoft)
// Arial Black e Impact vêm no Windows e no macOS (/System/Library/Fonts/Supplemental). Na biblioteca ficam com o nome do Windows.
etapa('4. Fontes');
fs.mkdirSync(PASTA_FONTES, { recursive: true });
for (const [arq, nome, nomesSistema] of [['ariblk.ttf', 'Arial Black', ['ariblk.ttf', 'Arial Black.ttf']], ['impact.ttf', 'Impact', ['impact.ttf', 'Impact.ttf']]]) {
  const destino = path.join(PASTA_FONTES, arq);
  if (fs.existsSync(destino)) { ok(`${nome} na biblioteca`); continue; }
  const origem = acharFonteSistema(nomesSistema);
  if (origem) { fs.copyFileSync(origem, destino); ok(`${nome} copiada do ${NOME_SO}`); }
  else if (arq === FONTE_PADRAO) falha(`Falta a fonte ${nome} (${arq}), que é a padrão da legenda. Procurei em: ${pastasFontesSistema().join(', ')}.`);
  else aviso(`Falta a fonte ${nome} (${arq}). Não é obrigatória.`);
}
const doKit = sincronizarFontes(); // Kit Premium instalado: as fontes dele vão para fontes\\
if (doKit) ok(`${doKit} fontes do Kit Premium copiadas`);
const qtd = fs.readdirSync(PASTA_FONTES).filter((f) => /\.(ttf|otf)$/i.test(f)).length;
ok(`${qtd} fontes na biblioteca`);

// ------------------------------------------------------------------ 5. modelos do Whisper (legenda automática)
etapa('5. Reconhecimento de fala (Whisper local)');
const MODELOS = ['Xenova/whisper-small', 'Xenova/whisper-base'];
if (process.argv.includes('--sem-modelos')) MODELOS.forEach((m) => (temWhisper(m) ? ok(m) : console.log(`  [DEPOIS] ${m}: o programa baixa na primeira abertura (ou no primeiro uso)`)));
else {
  for (const m of MODELOS) {
    const ja = temWhisper(m);
    if (!ja) console.log(`  Baixando ${m} (só na primeira vez; ${m.endsWith('small') ? '~240' : '~75'} MB)...`);
    try {
      // arquivo estragado (download interrompido antes) → carregarWhisper apaga e baixa de novo sozinho
      const asr = await carregarWhisper(m);
      try { await asr(new Float32Array(16000), { language: 'portuguese', task: 'transcribe' }); } // 1 s de silêncio: confere se roda
      finally { await asr.dispose?.(); }
      ok(`${m}${ja ? '' : ' (baixado)'}`);
    } catch (e) {
      const quebrado = ERRO_MODELO_QUEBRADO.test(String(e?.message || e));
      if (quebrado) apagarModelo(m); // não deixa o arquivo ruim para a próxima vez
      falha(`${m}: ${e.message}. ${quebrado
        ? 'O download chegou incompleto duas vezes (internet instável, antivírus ou firewall bloqueando huggingface.co). O arquivo ruim foi apagado: rode o instalador de novo, de preferência noutra internet.'
        : 'Confira a internet e rode o instalador de novo.'}`);
    }
  }
}

// ------------------------------------------------------------------ 6. Assistente de IA (é ele quem monta a edição)
etapa('6. Assistente de IA');
// o instalador oficial às vezes não põe %USERPROFILE%\.local\bin no PATH do Windows: aí o claude fica instalado mas
// "não é reconhecido como comando". Acrescenta a pasta no PATH do usuário (de vez, sem precisar de administrador).
if (WINDOWS && PASTA_CLAUDE && fs.existsSync(path.join(PASTA_CLAUDE, 'claude.exe'))) {
  const ps = [
    '$d = $env:VE_PASTA_CLAUDE.TrimEnd([char]92)',
    "$k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment')",
    "$p = [string]$k.GetValue('Path', '', 'DoNotExpandEnvironmentNames')",
    "$lista = $p -split ';' | Where-Object { $_ } | ForEach-Object { [Environment]::ExpandEnvironmentVariables($_).TrimEnd([char]92) }",
    "if ($lista -contains $d) { 'JA' } else {",
    "  $novo = if ($p) { $p.TrimEnd(';') + ';' + $d } else { $d }",
    "  $k.SetValue('Path', $novo, 'ExpandString')",
    // avisa o Windows que o PATH mudou (terminais abertos depois já enxergam o claude)
    "  [Environment]::SetEnvironmentVariable('VOLKTRA_PATH', '1', 'User'); [Environment]::SetEnvironmentVariable('VOLKTRA_PATH', $null, 'User')",
    "  'OK' }",
  ].join('\n');
  const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')],
    { encoding: 'utf8', windowsHide: true, env: { ...process.env, VE_PASTA_CLAUDE: PASTA_CLAUDE } });
  const saida = String(r.stdout || '').trim();
  if (saida.endsWith('OK')) ok('Pasta do Claude Code acrescentada ao PATH do Windows (o comando "claude" passa a funcionar em qualquer terminal novo)');
  else if (!saida.endsWith('JA')) aviso(`Não consegui pôr a pasta do Claude Code no PATH do Windows. Se o comando "claude" não for reconhecido, acrescente ${PASTA_CLAUDE} ao PATH do usuário.`);
}
// Mac/Linux: o instalador oficial põe o claude em ~/.local/bin, que nem sempre está no PATH do Terminal → acrescenta no ~/.zshrc / ~/.bashrc
if (!WINDOWS && fs.existsSync(EXE_CLAUDE)) {
  const perfil = path.join(os.homedir(), MAC || (process.env.SHELL || '').endsWith('zsh') ? '.zshrc' : '.bashrc');
  const linha = 'export PATH="$HOME/.local/bin:$PATH"';
  let txt = ''; try { txt = fs.readFileSync(perfil, 'utf8'); } catch { }
  if (!txt.includes('.local/bin')) {
    try { fs.appendFileSync(perfil, `${txt && !txt.endsWith('\n') ? '\n' : ''}# Claude Code (acrescentado pelo VolktraEditor)\n${linha}\n`); ok(`Pasta do Claude Code acrescentada ao ${path.basename(perfil)} (o comando "claude" funciona em qualquer Terminal novo)`); }
    catch { aviso(`Não consegui pôr a pasta do Claude Code no PATH. Se o comando "claude" não for reconhecido, acrescente esta linha ao ${perfil}: ${linha}`); }
  }
}
// assistente de IA: --ia <claude|codex|antigravity|gemini> (o instalador pergunta) passa a valer no programa
{
  const { IAS, adaptador, versaoIA, escolha, salvarEscolha } = await import('../interface/ias.mjs');
  const i = process.argv.indexOf('--ia'), pedida = i > 0 ? String(process.argv[i + 1] || '') : '';
  if (pedida && IAS.includes(pedida)) salvarEscolha({ ia: pedida });
  const ia = escolha().ia;
  for (const id of IAS) {
    const v = versaoIA(id), A = adaptador(id);
    if (v.ok) ok(`${A.nome} ${v.versao}${id === ia ? '  ← IA escolhida' : ''}`);
    else if (id === ia && process.argv.includes('--sem-modelos')) console.log('  [DEPOIS] A IA você escolhe, instala e conecta pela tela do programa');
    else if (id === ia) aviso(`${A.nome} (a IA escolhida) não foi encontrado. Sem ele dá para usar a interface e o aprimorador de voz, mas não editar os vídeos. No programa: menu Assistentes de IA.`);
  }
}

// ------------------------------------------------------------------ 7. Atalho (abre como programa, em janela própria)
etapa(MAC ? '7. Atalho na Mesa (VolktraEditor.app)' : '7. Atalho na Área de Trabalho');
try {
  const { garantirIcone, criarAtalho, acharNavegador } = await import('../interface/janela.mjs');
  const icone = garantirIcone({ RAIZ, ffmpeg: ffmpeg() });
  const lnk = criarAtalho({ RAIZ, ico: icone?.ico, png: icone?.png });
  if (lnk) ok(MAC ? 'VolktraEditor.app criado na Mesa e em Aplicativos do usuário (abre em janela própria, como programa)' : `Atalho "VolktraEditor" criado (${lnk})`);
  else aviso(`Não consegui criar o atalho. Use o "${atalho('Abrir')}".`);
  if (!acharNavegador()) aviso('Chrome/Edge não encontrado: o VolktraEditor vai abrir no navegador padrão, numa aba.');
} catch (e) { aviso('Atalho: ' + e.message); }

// ------------------------------------------------------------------ resumo
console.log('\n' + '='.repeat(60));
if (erros.length) {
  console.log(`  Faltou ${erros.length} coisa(s) obrigatória(s):`);
  erros.forEach((e) => console.log('   - ' + e));
} else console.log('  Tudo certo! O VolktraEditor está pronto para usar.');
if (avisos.length) { console.log('  Avisos:'); avisos.forEach((a) => console.log('   - ' + a)); }
console.log('='.repeat(60));
fs.writeFileSync(path.join(RAIZ, 'motor', 'instalacao.json'), JSON.stringify({
  em: new Date().toISOString(), node: process.versions.node, sistema: `${os.type()} ${os.release()}`, erros, avisos,
}, null, 1));
process.exit(erros.length ? 1 : 0);
