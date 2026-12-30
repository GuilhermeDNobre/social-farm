// Instala o iPhone CLI (iph) no Windows, em ~/.local/bin. No Mac, use o instalador oficial dele.
import { rmSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { replaceFile } from '../src/server/system.ts'
import { download, extract, verify } from './baixar.mjs'

const RELEASE_URL = 'https://github.com/HyunSeob/iphone-cli/releases/latest/download'
const ASSET = 'iph-windows-x86_64.zip'
const target = path.join(homedir(), '.local', 'bin', 'iph.exe')

if (process.platform !== 'win32') throw new Error('Este instalador é só para o Windows.')

console.log('Baixando o iPhone CLI (iph)…')
const [archive, sums] = await Promise.all([download(`${RELEASE_URL}/${ASSET}`), download(`${RELEASE_URL}/${ASSET}.sha256`)])
verify(archive, sums, ASSET)
// Na mesma unidade do destino, para a troca ser imediata.
const staging = path.join(path.dirname(target), 'iph.novo')
extract(archive, staging)
replaceFile(path.join(staging, 'iph.exe'), target)
rmSync(staging, { recursive: true, force: true })
console.log(`iPhone CLI instalado em ${target}`)
