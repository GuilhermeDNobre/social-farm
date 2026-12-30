import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, expect, it, vi } from 'vitest'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-fotos-'))
vi.stubEnv('UGC_DATA_DIR', dir)
const { readMedia, savePhoto } = await import('@/server/media')

afterAll(() => {
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, maxRetries: 20, retryDelay: 100 })
})

it.each(['jpeg', 'png', 'webp'] as const)('reduz uma foto %s e guarda como JPG', async (format) => {
  const source = await sharp({ create: { width: 3200, height: 1600, channels: 3, background: 'red' } }).toFormat(format).toBuffer()
  const result = await savePhoto(new File([new Uint8Array(source)], `foto.${format}`))
  if (!result.ok) throw Error(result.error)
  expect(await sharp(await readMedia(result.value)).metadata()).toMatchObject({ format: 'jpeg', width: 1600, height: 800 })
})

it('recusa um arquivo que não é imagem', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  expect(await savePhoto(new File(['texto'], 'nota.txt'))).toMatchObject({ ok: false })
  log.mockRestore()
})
