import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, expect, it, vi } from 'vitest'
import { command, commandLine, env, isAlive, killTree, replaceFile, runTool, shimTarget } from '@/server/system'
import { fakeCommand } from '@/test/fake-command'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-sistema com espaço-'))
afterAll(() => {
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, maxRetries: 20, retryDelay: 100 })
})

it('encontra o JavaScript nos atalhos .cmd do npm e do pnpm', () => {
  const shim = path.resolve('atalhos', 'codex.cmd')
  const expected = path.resolve('atalhos', 'node_modules/@openai/codex/bin/codex.js')
  const npm = 'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*'
  const pnpm = '@IF EXIST "%~dp0\\node.exe" (\r\n  "%~dp0\\node.exe"  "%~dp0\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n)'
  expect(shimTarget(shim, npm)).toBe(expected)
  expect(shimTarget(shim, pnpm)).toBe(expected)
  const claude = '@ECHO off\r\n"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*'
  expect(shimTarget(shim, claude)).toBe(path.resolve('atalhos', 'node_modules/@anthropic-ai/claude-code/bin/claude.exe'))
  expect(shimTarget(shim, '@echo off')).toBeNull()
})

it('entrega argumentos com aspas, acentos e barras intactos', async () => {
  fakeCommand(dir, 'eco', "#!/usr/bin/env node\nconsole.log(JSON.stringify(process.argv.slice(2)))")
  vi.stubEnv('PATH', dir + path.delimiter + process.env.PATH)
  const args = ['role=button label="Agora não"', '{a="C:\\\\x",b=["1 & 2", "%PATH%"]}', 'fim\\']
  expect(JSON.parse((await runTool('eco', args)).stdout)).toEqual(args)
})

it('mantém uma única variável PATH', () => {
  if (process.platform === 'win32') expect(Object.keys(env()).filter((name) => name.toUpperCase() === 'PATH')).toEqual(['PATH'])
  expect(env().PATH?.split(path.delimiter)).toContain(path.dirname(process.execPath))
  expect(command('programa-que-nao-existe')).toEqual(['programa-que-nao-existe'])
})

it('identifica e encerra um processo junto com os filhos dele', async () => {
  const child = spawn(process.execPath, ['-e', `
    const child = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(()=>{},500)'])
    console.log(child.pid); setInterval(()=>{},500)`, 'marca-da-sessao'],
  { detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] })
  const grandchild = Number(await new Promise<string>((resolve) => child.stdout.once('data', (data) => resolve(String(data)))))
  expect(await commandLine(child.pid!)).toContain('marca-da-sessao')
  expect(isAlive(grandchild)).toBe(true)
  killTree(child.pid!)
  await vi.waitFor(() => expect([child.pid!, grandchild].map(isAlive)).toEqual([false, false]), { timeout: 5000 })
}, 20_000)

it('troca um arquivo que já existe', () => {
  const [from, to] = [path.join(dir, 'novo'), path.join(dir, 'atual')]
  writeFileSync(from, 'novo')
  writeFileSync(to, 'velho')
  replaceFile(from, to)
  expect(readFileSync(to, 'utf8')).toBe('novo')
})
