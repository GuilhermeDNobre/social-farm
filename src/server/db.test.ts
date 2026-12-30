import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it, vi } from 'vitest'

it('migra o @ único para um @ por rede sem apagar o histórico por cascata', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ugc-redes-'))
  vi.stubEnv('UGC_DATA_DIR', dir)
  const old = new DatabaseSync(path.join(dir, 'ugc.db'))
  old.exec(`
    PRAGMA user_version = 1;
    CREATE TABLE personas (id INTEGER PRIMARY KEY, name TEXT, about TEXT, status TEXT, created_at INTEGER);
    CREATE TABLE accounts (
      id INTEGER PRIMARY KEY, persona_id INTEGER REFERENCES personas(id) ON DELETE CASCADE, handle TEXT UNIQUE,
      nickname TEXT, bio TEXT, avatar_file TEXT, followers INTEGER, likes INTEGER, video_count INTEGER,
      last_attempt_at INTEGER, last_synced_at INTEGER, last_error TEXT, marked_warm_at INTEGER
    );
    CREATE TABLE account_snapshots (
      account_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE, day TEXT, followers INTEGER,
      likes INTEGER, video_count INTEGER, PRIMARY KEY(account_id, day)
    );
    INSERT INTO personas VALUES (5,'Ana','','active',1);
    INSERT INTO accounts (id, persona_id, handle, marked_warm_at) VALUES (7,5,'ana',123);
    INSERT INTO account_snapshots VALUES (7,'2026-12-28',42,5,1);
  `)
  old.close()
  const { getDb } = await import('@/server/db')
  const store = await import('@/server/store')
  const db = getDb()
  try {
    expect(store.getAccount(7)).toMatchObject({ handle: 'ana', platform: 'tiktok', markedWarmAt: 123 })
    expect(store.listFollowerSnapshots()).toEqual([{ accountId: 7, day: '2026-12-28', followers: 42 }])
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    const instagram = store.insertAccount(5, 'ana', 'instagram')
    expect(instagram).not.toBe(7)
    store.deleteAccount(7)
    expect(store.getAccount(instagram)?.platform).toBe('instagram')
    expect(store.listFollowerSnapshots()).toEqual([])
  } finally {
    db.close()
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, maxRetries: 20, retryDelay: 100 })
  }
})
