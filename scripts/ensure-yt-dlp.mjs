// Baixa o yt-dlp oficial para bin/ e o renova a cada 14 dias.
// O TikTok muda com frequência e uma versão antiga para de ler os vídeos.
import { existsSync, rmSync, statSync, utimesSync } from 'node:fs'
import path from 'node:path'
import { replaceFile } from '../src/server/system.ts'
import { ytDlpPath as executable } from '../src/server/paths.ts'
import { download, extract, verify } from './baixar.mjs'

const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000
const RELEASE_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download'
const ASSET = process.platform === 'win32' ? 'yt-dlp_win.zip' : 'yt-dlp_macos.zip'

const installDir = path.dirname(executable)

const install = async () => {
  const [archive, sums] = await Promise.all([download(`${RELEASE_URL}/${ASSET}`), download(`${RELEASE_URL}/SHA2-256SUMS`)])
  verify(archive, sums, ASSET)
  const stagingDir = `${installDir}.novo`
  extract(archive, stagingDir)
  rmSync(installDir, { recursive: true, force: true })
  replaceFile(stagingDir, installDir)
  const now = new Date()
  utimesSync(executable, now, now)
}

const installed = existsSync(executable)
const isFresh = installed && Date.now() - statSync(executable).mtimeMs < MAX_AGE_MS

if (!isFresh) {
  console.log(installed ? 'Atualizando o leitor do TikTok (yt-dlp)…' : 'Baixando o leitor do TikTok (yt-dlp)…')
  try {
    await install()
    console.log('Leitor do TikTok pronto.')
  } catch (error) {
    if (!installed) throw error
    console.warn(`Não consegui atualizar o yt-dlp, sigo com a versão atual: ${error.message}`)
  }
}
