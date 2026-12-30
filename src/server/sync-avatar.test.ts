import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-avatar-'))
process.env.UGC_DATA_DIR = dir
const store = await import('@/server/store')
const { syncAccounts } = await import('@/server/sync')
const { getDb } = await import('@/server/db')

const stats = { followerCount: 0, heartCount: 0, videoCount: 0 }
const user = { secUid: 'MS4', nickname: 'Bia', signature: '', avatarLarger: 'https://cdn.test/a.jpg', privateAccount: false }
const page = `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({
  __DEFAULT_SCOPE__: { 'webapp.user-detail': { statusCode: 0, userInfo: { user, stats } } },
})}</script>`

const mockTikTok = (avatar: () => Response): void => {
  vi.stubGlobal('fetch', async (url: string) => (url.startsWith('https://www.tiktok.com/') ? new Response(page) : avatar()))
}

const jpeg = (content: string) => (): Response => new Response(content, { headers: { 'content-type': 'image/jpeg' } })

describe('foto de perfil na atualização', () => {
  const accountId = store.insertAccount(store.insertPersona('Bia', ''), 'bia')
  const media = path.join(dir, 'media')

  const syncAvatar = async (avatar: () => Response): Promise<string> => {
    mockTikTok(avatar)
    await syncAccounts([accountId])
    const account = store.getAccount(accountId)
    expect(account?.lastError).toBeNull()
    return account?.avatarFile ?? ''
  }

  afterEach(() => vi.unstubAllGlobals())
  afterAll(() => {
    getDb().close()
    rmSync(dir, { recursive: true, maxRetries: 20, retryDelay: 100 })
  })

  it('ignora o Instagram até quando o ID chega em uma atualização manual', async () => {
    const id = store.insertAccount(store.insertPersona('Lu', ''), 'lu', 'instagram')
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await syncAccounts([id])
    expect(fetch).not.toHaveBeenCalled()
    expect(store.getAccount(id)).toMatchObject({ lastAttemptAt: null, lastError: null })
  })

  it('troca o nome do arquivo só quando a foto muda e apaga a anterior', async () => {
    const first = await syncAvatar(jpeg('antiga'))
    expect(await syncAvatar(jpeg('antiga'))).toBe(first)

    const second = await syncAvatar(jpeg('nova'))
    expect(second).not.toBe(first)
    expect(readdirSync(media)).toEqual([second])
    expect(readFileSync(path.join(media, second), 'utf8')).toBe('nova')
  })

  it('mantém a foto atual quando o download falha', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const current = store.getAccount(accountId)?.avatarFile
    expect(await syncAvatar(() => new Response(null, { status: 403 }))).toBe(current)
    expect(readdirSync(media)).toEqual([current])
  })
})
