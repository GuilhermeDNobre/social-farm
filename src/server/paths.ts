import { mkdirSync } from 'node:fs'
import path from 'node:path'

export const dataDir = process.env.UGC_DATA_DIR ?? path.join(process.cwd(), 'data')
export const mediaDir = path.join(dataDir, 'media')
export const ytDlpPath = path.join(
  process.cwd(), 'bin', 'yt-dlp', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp_macos',
)

export const ensureDataDirs = (): void => {
  mkdirSync(mediaDir, { recursive: true })
}
