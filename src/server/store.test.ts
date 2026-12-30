import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-teste-'))
process.env.UGC_DATA_DIR = dir
const store = await import('@/server/store')
const { getDb } = await import('@/server/db')

const tiktokVideo = { id: 'v1', description: 'oi', postedAt: 10, duration: 5, coverUrl: null, views: 1, likes: 0, comments: 0, shares: 0, saves: 0 }

describe('store', () => {
  let personaId = 0
  let accountId = 0

  beforeAll(() => {
    personaId = store.insertPersona('Bia', '')
    accountId = store.insertAccount(personaId, 'bia')
  })
  afterAll(() => {
    getDb().close()
    rmSync(dir, { recursive: true, maxRetries: 20, retryDelay: 100 })
  })

  it('atualiza o vídeo sem perder a capa e guarda uma medição por dia', () => {
    store.saveVideos(accountId, [tiktokVideo], new Map([['v1', 'capa-v1.jpg']]), '2026-12-27')
    store.saveVideos(accountId, [{ ...tiktokVideo, views: 50 }], new Map(), '2026-12-28')
    store.saveVideos(accountId, [{ ...tiktokVideo, views: 60 }], new Map(), '2026-12-28')
    expect(store.listVideos()).toMatchObject([{ id: 'v1', handle: 'bia', views: 60, coverFile: 'capa-v1.jpg' }])
    expect(getDb().prepare('SELECT day, views FROM video_snapshots ORDER BY day').all()).toMatchObject([
      { day: '2026-12-27', views: 1 }, { day: '2026-12-28', views: 60 },
    ])
  })

  it('mantém os dados anteriores e o erro quando a atualização falha', () => {
    store.saveSyncFailure(accountId, 'caiu')
    expect(store.getAccount(accountId)).toMatchObject({ lastError: 'caiu', lastSyncedAt: expect.any(Number) })
    expect(store.listVideos()).toHaveLength(1)
  })

  it('promove outra foto quando a principal sai', () => {
    store.insertPhoto(personaId, 'foto-a.jpg')
    store.insertPhoto(personaId, 'foto-b.jpg')
    const [main] = store.listPhotos()
    expect(main).toMatchObject({ file: 'foto-a.jpg', isMain: true })
    if (main) store.deletePhoto(main)
    expect(store.listPhotos()).toMatchObject([{ file: 'foto-b.jpg', isMain: true }])
  })

  it('recusa o mesmo @ em duas personas e sabe de quem é', () => {
    expect(() => store.insertAccount(personaId, 'bia')).toThrow()
    expect(store.findAccountOwner('bia')).toBe('Bia')
  })

  it('guarda, corrige e protege aquecimentos do mesmo horário', () => {
    const entry = { startedAt: 100, minutes: 15, videosWatched: 1, videosPartial: 6, likes: 2, comments: 3, follows: 4, saves: 5, searches: 'enxoval', notes: 'ok', warning: '' }
    expect(store.insertWarmup(accountId, entry)).toBe(true)
    expect(store.insertWarmup(accountId, { ...entry, likes: 99 })).toBe(false)
    expect(store.insertWarmup(accountId, { ...entry, startedAt: 200 })).toBe(true)
    const [latest] = store.listWarmupSessions()
    expect(latest).toMatchObject({ ...entry, startedAt: 200, accountId })
    expect(store.updateWarmup(latest?.id ?? 0, entry)).toBe(false)
    expect(store.updateWarmup(latest?.id ?? 0, { ...entry, startedAt: 300, videosPartial: 0, likes: 7 })).toBe(true)
    expect(store.listWarmupSessions()).toMatchObject([{ startedAt: 300, videosPartial: 0, likes: 7 }, { startedAt: 100, likes: 2 }])
  })

  it('marca a conta como aquecida e guarda a regra', () => {
    store.setMarkedWarm(accountId, 500)
    expect(store.findAccountByHandle('bia')?.markedWarmAt).toBe(500)
    store.updateWarmupRule({ days: 5, minutes: 60, pauseDays: 4 })
    expect(store.getWarmupRule()).toEqual({ days: 5, minutes: 60, pauseDays: 4 })
  })

  it('apaga a persona com contas e vídeos e devolve os arquivos', () => {
    expect(store.deletePersona(personaId).toSorted()).toEqual(['capa-v1.jpg', 'foto-b.jpg'])
    expect(store.listAccounts()).toEqual([])
    expect(store.listVideos()).toEqual([])
    expect(store.listWarmupSessions()).toEqual([])
  })
})
