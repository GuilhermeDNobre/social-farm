// Confere o que o painel precisa neste computador e ajuda a instalar o que falta.
// No terminal, pergunta antes de cada passo. Sem terminal (um agente, por exemplo), só mostra o que fazer.
import './alias.mjs'
import { spawnSync } from 'node:child_process'
import { connect } from 'node:net'
import { createInterface } from 'node:readline/promises'

const { command: resolve, env, isWindows } = await import('../src/server/system.ts')
const { latestBatch } = await import('../src/server/iphone-runner.ts')

const CLAUDE_INSTALL = 'npm install -g @anthropic-ai/claude-code'
const IPH_INSTALL = isWindows
  ? 'node scripts/instalar-iph.mjs'
  : 'curl -fsSL https://raw.githubusercontent.com/HyunSeob/iphone-cli/main/install.sh | sh'
const APPLE_INSTALL = 'winget install --exact --id Apple.AppleMobileDeviceSupport'
const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY)

// O mesmo PATH da fila: se funciona aqui, funciona no painel.
const read = (command, args) => {
  const [file, ...prefix] = resolve(command)
  const { status, stdout } = spawnSync(file, [...prefix, ...args], { env: env(), encoding: 'utf8', timeout: 20_000, windowsHide: true })
  return { ok: status === 0, stdout: stdout ?? '' }
}

const ok = (text) => console.log(`✓ ${text}`)
const missing = (text, command) => console.log(`✗ ${text}\n  Rode: ${command}`)

const confirm = async (question) => {
  const terminal = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const answer = (await terminal.question(`  ${question} [S/n] `)).trim().toLowerCase()
    return ['', 's', 'sim'].includes(answer)
  } finally {
    terminal.close()
  }
}

/** Se faltar, oferece o comando e confere de novo. */
const ensure = async ({ check, ready, problem, command, question }) => {
  if (await check()) {
    ok(ready)
    return true
  }
  missing(problem, command)
  if (!interactive || !(await confirm(question))) return false
  // O sh no Mac e o cmd.exe no Windows.
  spawnSync(command, { shell: true, env: env(), stdio: 'inherit' })
  if (await check()) {
    ok(ready)
    return true
  }
  console.log(`✗ Ainda não deu certo. Confira a mensagem acima e rode "pnpm configurar" de novo.`)
  return false
}

const phoneReady = () => {
  const { stdout } = read('iph', ['devices'])
  if (!stdout.trim().startsWith('{')) return false
  return (JSON.parse(stdout).devices ?? []).some((device) => device.ready)
}

/** O serviço da Apple que conversa com o iPhone por cabo atende nesta porta do Windows. */
const appleServiceReady = () => new Promise((done) => {
  const socket = connect({ host: '127.0.0.1', port: 27015, timeout: 3000 })
  const finish = (ready) => {
    socket.destroy()
    done(ready)
  }
  socket.once('connect', () => finish(true)).once('error', () => finish(false)).once('timeout', () => finish(false))
})

const steps = [
  {
    check: () => read('claude', ['--version']).ok,
    ready: 'Claude Code instalado',
    problem: 'O Claude Code não está instalado.',
    command: CLAUDE_INSTALL,
    question: 'Instalar agora?',
  },
  {
    check: () => read('claude', ['auth', 'status']).ok,
    ready: 'Claude conectado à sua conta',
    problem: 'O Claude ainda não está conectado à sua conta.',
    command: 'claude auth login',
    question: 'Entrar agora? O navegador vai abrir.',
  },
  {
    check: () => read('iph', ['--version']).ok,
    ready: 'iPhone CLI (iph) instalado',
    problem: 'O iPhone CLI (iph) não está instalado.',
    command: IPH_INSTALL,
    question: 'Baixar e instalar agora?',
  },
  ...(isWindows ? [{
    check: appleServiceReady,
    ready: 'Serviço de dispositivos da Apple ativo',
    problem: 'O serviço de dispositivos da Apple não respondeu. Se você já usa o app Dispositivos Apple, basta abri-lo.',
    command: APPLE_INSTALL,
    question: 'Instalar o serviço agora?',
  }] : []),
  {
    check: phoneReady,
    ready: 'iPhone pronto',
    problem: 'Nenhum iPhone pronto. Conecte o cabo, desbloqueie e toque em Confiar.',
    command: 'iph setup --human',
    question: 'Preparar o iPhone agora?',
  },
]

const main = async () => {
  if (process.platform !== 'darwin' && !isWindows) {
    console.log('✗ As sessões no iPhone só funcionam no macOS e no Windows.')
    return false
  }
  // O preparo do iPhone envia gestos e atrapalharia uma sessão em andamento.
  if (latestBatch()?.active) {
    console.log('✗ Há uma fila rodando no iPhone. Espere terminar ou pare a fila no painel.')
    return false
  }
  for (const step of steps) if (!(await ensure(step))) return false
  return true
}

if (await main()) console.log('\nTudo pronto. Rode "pnpm dev" e abra http://127.0.0.1:4477')
else {
  console.log('\nO painel já abre com "pnpm dev". Só as sessões no iPhone dependem destes passos.')
  process.exitCode = 1
}
