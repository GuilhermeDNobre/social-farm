import { writeFileSync } from 'node:fs'
import path from 'node:path'

/**
 * Põe na pasta um programa de mentira, escrito em sh ou em Node.
 * No Windows ele ganha um atalho `.cmd` igual ao do npm, que é como o Claude chega ao painel.
 */
export const fakeCommand = (dir: string, name: string, script: string): void => {
  if (process.platform !== 'win32') {
    writeFileSync(path.join(dir, name), script, { mode: 0o700 })
    return
  }
  const isNode = script.startsWith('#!/usr/bin/env node')
  const source = path.join(dir, `${name}.sh`)
  if (!isNode) writeFileSync(source, script)
  // O sh vem com o Git para Windows.
  writeFileSync(path.join(dir, `${name}.cjs`), isNode ? script : `const { spawnSync } = require('node:child_process')
const { status } = spawnSync('sh', [${JSON.stringify(source)}, ...process.argv.slice(2)], { stdio: 'inherit', windowsHide: true })
process.exit(status ?? 1)
`)
  writeFileSync(path.join(dir, `${name}.cmd`), `@ECHO off\r\nnode "%~dp0\\${name}.cjs" %*\r\n`)
}
