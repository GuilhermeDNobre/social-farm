// Diferenças entre macOS e Windows ao abrir e encerrar programas.
// A ponte do iPhone também usa este arquivo direto pelo Node, então não importe nada com `@/` aqui.
import { execFile, execFileSync, spawn } from 'node:child_process'
import { existsSync, readFileSync, renameSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

export const isWindows = process.platform === 'win32'

const system32 = (...parts: string[]): string => path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', ...parts)
const powershell = system32('WindowsPowerShell', 'v1.0', 'powershell.exe')

const extraFolders = (): string[] => {
  // O npm instala o Claude ao lado do Node, seja qual for o gerenciador de versões.
  const common = [path.dirname(process.execPath), path.join(homedir(), '.local', 'bin')]
  if (!isWindows) return [...common, '/opt/homebrew/bin', '/usr/local/bin']
  return process.env.APPDATA ? [...common, path.join(process.env.APPDATA, 'npm')] : common
}

/** O ambiente dos programas externos, com as pastas em que o Claude e o iph costumam ficar. */
export const env = (): NodeJS.ProcessEnv => {
  // No Windows a variável costuma se chamar `Path`. Duas grafias juntas confundem os programas filhos.
  const rest = Object.entries(process.env).filter(([name]) => !isWindows || name.toUpperCase() !== 'PATH')
  return { ...Object.fromEntries(rest), PATH: [process.env.PATH ?? '', ...extraFolders()].join(path.delimiter) }
}

/** Lê de um atalho `.cmd` do npm ou do pnpm qual arquivo ele abre: um JavaScript ou, no Claude Code, um `.exe`. */
export const shimTarget = (shim: string, content: string): string | null => {
  const target = content.match(/"([^"\r\n]+\.(?:[cm]?js|exe))"\s+%\*/)?.[1]
  if (!target) return null
  const file = target.replace(/^(?:%~dp0|%dp0%)[\\/]?/i, '').replaceAll('\\', path.sep)
  return path.resolve(path.dirname(shim), file)
}

/**
 * Como abrir um programa do PATH. O Windows só abre `.exe` direto, e o npm cria atalhos `.cmd`.
 * Abrir direto o que o atalho abriria evita o cmd.exe, que estragaria aspas e acentos dos argumentos.
 */
export const command = (name: string): [file: string, ...args: string[]] => {
  if (!isWindows) return [name]
  for (const folder of (env().PATH ?? '').split(path.delimiter).filter(Boolean)) {
    const executable = path.join(folder, `${name}.exe`)
    if (existsSync(executable)) return [executable]
    const shim = path.join(folder, `${name}.cmd`)
    const target = existsSync(shim) ? shimTarget(shim, readFileSync(shim, 'utf8')) : null
    if (target && existsSync(target)) return target.endsWith('.exe') ? [target] : [process.execPath, target]
  }
  return [name]
}

interface RunOptions {
  timeout?: number
  maxBuffer?: number
}

/** Executa o Claude ou o iph e espera terminar. */
export const runTool = (name: string, args: string[], options: RunOptions = {}): Promise<{ stdout: string; stderr: string }> => {
  const [file, ...prefix] = command(name)
  return run(file, [...prefix, ...args], { ...options, env: env(), encoding: 'utf8', windowsHide: true })
}

export const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM: o processo existe, mas é de outro usuário.
    return error instanceof Error && 'code' in error && error.code === 'EPERM'
  }
}

/** O comando completo de um processo, para conferir se ele é mesmo o que abrimos. */
export const commandLine = async (pid: number): Promise<string> => {
  if (!Number.isInteger(pid) || pid <= 0) return ''
  if (!isWindows) return (await run('ps', ['-ww', '-o', 'command=', '-p', String(pid)])).stdout
  const query = `(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CommandLine`
  return (await run(powershell, ['-NoProfile', '-NonInteractive', '-Command', query], { windowsHide: true })).stdout
}

/** Encerra um processo aberto como líder de grupo e tudo o que ele abriu. */
export const killTree = (pid: number): void => {
  if (!isWindows) {
    process.kill(-pid, 'SIGKILL')
    return
  }
  try {
    execFileSync(system32('taskkill.exe'), ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
  } catch (error) {
    // O taskkill também falha quando o processo acabou de sair.
    if (isAlive(pid)) throw error
  }
}

/** Troca um arquivo de uma vez. No Windows, um leitor ou o antivírus pode segurar o destino por instantes. */
export const replaceFile = (from: string, to: string): void => {
  for (let attempt = 1; ; attempt++) {
    try {
      renameSync(from, to)
      return
    } catch (error) {
      const busy = error instanceof Error && 'code' in error && ['EPERM', 'EACCES', 'EBUSY'].includes(String(error.code))
      if (!isWindows || !busy || attempt === 40) throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
    }
  }
}

/** Impede o Windows de dormir enquanto este processo existir. No Mac, quem cuida disso é o caffeinate. */
export const keepAwake = (): void => {
  if (!isWindows) return
  // ES_CONTINUOUS | ES_SYSTEM_REQUIRED. O pedido vale enquanto o PowerShell que o fez estiver aberto.
  const script = `$farm = Add-Type -PassThru -Name Power -Namespace Farm -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);'
[void]$farm::SetThreadExecutionState([uint32]2147483649)
Wait-Process -Id ${process.pid}`
  const child = spawn(powershell, ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: 'ignore', windowsHide: true })
  child.on('error', (error) => console.warn('O computador pode dormir durante a fila', error))
  child.unref()
}
