import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { encodeArguments } from '@/lib/action-body'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-servidor-'))
process.env.UGC_DATA_DIR = dir
const store = await import('@/server/store')
const { getDb } = await import('@/server/db')
const { mediaDir } = await import('@/server/paths')
const { app } = await import('@/server/app')

const get = (address: string): Response | Promise<Response> => app.request(`http://127.0.0.1:4477${address}`)
const act = (name: string, args: unknown[], site = 'same-origin'): Response | Promise<Response> =>
  app.request(`http://127.0.0.1:4477/api/acoes/${name}`, {
    method: 'POST', headers: { 'sec-fetch-site': site }, body: encodeArguments(args),
  })

describe('servidor do painel', () => {
  let personaId = 0
  let accountId = 0

  beforeAll(() => {
    personaId = store.insertPersona('Bia', '')
    accountId = store.insertAccount(personaId, 'bia')
    writeFileSync(path.join(mediaDir, 'capa-1.png'), 'imagem')
  })
  afterAll(() => {
    getDb().close()
    rmSync(dir, { recursive: true, maxRetries: 20, retryDelay: 100 })
  })

  it('entrega os dados de cada tela', async () => {
    expect(await (await get('/api/telas/painel')).json()).toMatchObject({
      navigation: { pendingToday: 1, personas: [{ id: personaId }] }, staleAccountIds: [accountId],
    })
    expect(await (await get('/api/telas/inicio')).json()).toMatchObject({ personas: [{ overview: { persona: { name: 'Bia' } }, warmup: 'not_started' }] })
    expect(await (await get(`/api/telas/personas/${personaId}`)).json()).toMatchObject({ overview: { accounts: [{ handle: 'bia' }] }, warmups: [{ account: { id: accountId } }] })
    expect(await (await get('/api/telas/aquecimento')).json()).toMatchObject({ pendingToday: 1, phoneAccounts: [{ id: accountId, reason: '' }] })
    expect(await (await get(`/api/telas/aquecimento/${accountId}`)).json()).toMatchObject({ warmup: { account: { id: accountId } }, personaWarmups: [{}] })
  })

  it('responde 404 para persona, conta, ação ou imagem que não existe', async () => {
    const paths = ['/api/telas/personas/99', '/api/telas/personas/abc', '/api/telas/aquecimento/99', '/media/..%2Fugc.db', '/media/ugc.db']
    expect(await Promise.all(paths.map(async (address) => (await get(address)).status))).toEqual([404, 404, 404, 404, 404])
    expect((await act('toString', [])).status).toBe(404)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect((await get('/media/sumiu.png')).status).toBe(404)
  })

  it('entrega a imagem com o tipo certo', async () => {
    const response = await get('/media/capa-1.png')
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(await response.text()).toBe('imagem')
  })

  it('executa a ação só quando o pedido vem do próprio painel', async () => {
    expect((await act('deletePersonaAction', [personaId], 'cross-site')).status).toBe(403)
    expect(store.getPersona(personaId)).not.toBeNull()
    expect(await (await act('markWarmAction', [accountId, true])).json()).toEqual({ ok: true, value: null })
    expect(store.getAccount(accountId)?.markedWarmAt).not.toBeNull()
  })

  it('recusa um domínio de fora apontado para este Mac', async () => {
    expect((await app.request('http://site-malicioso.com:4477/api/telas/inicio')).status).toBe(403)
  })
})
