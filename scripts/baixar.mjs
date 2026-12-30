// Baixa um .zip oficial, confere a soma de verificação e extrai sem depender de outros programas.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export const download = async (url) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) })
  if (!response.ok) throw new Error(`Download de ${url.split('/').at(-1)} falhou (HTTP ${response.status})`)
  return Buffer.from(await response.arrayBuffer())
}

/** `sums` é o arquivo publicado junto com o pacote, com uma linha "soma  nome" para cada item. */
export const verify = (archive, sums, name) => {
  const expected = sums
    .toString('utf8')
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .find(([, file]) => file?.replace(/^\*/, '') === name)?.[0]
  const actual = createHash('sha256').update(archive).digest('hex')
  if (!expected || expected.toLowerCase() !== actual) throw new Error(`A soma de verificação de ${name} não confere`)
}

/** Extrai em uma pasta nova. */
export const extract = (archive, folder) => {
  const zipPath = `${folder}.zip`
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(path.dirname(folder), { recursive: true })
  writeFileSync(zipPath, archive)
  if (process.platform === 'win32') {
    mkdirSync(folder)
    // O tar do Windows lê .zip. O caminho completo evita o tar do Git, que não lê.
    const tar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
    execFileSync(tar, ['-xf', zipPath, '-C', folder], { windowsHide: true })
  } else execFileSync('/usr/bin/ditto', ['-x', '-k', zipPath, folder])
  rmSync(zipPath)
}
