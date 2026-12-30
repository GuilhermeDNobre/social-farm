import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { z } from 'zod'
import { ytDlpPath } from '@/server/paths'
import { type Result, failure, success } from '@/lib/result'

const run = promisify(execFile)

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'
const SECONDS_BETWEEN_PAGES = '0.75'
const MISSING_ACCOUNT_CODES = new Set([10202, 10221, 10222, 10223])

export interface TikTokProfile {
  secUid: string
  nickname: string
  bio: string
  avatarUrl: string
  isPrivate: boolean
  followers: number
  likes: number
  videoCount: number
}

export interface TikTokVideo {
  id: string
  description: string
  postedAt: number
  duration: number | null
  coverUrl: string | null
  views: number
  likes: number
  comments: number
  shares: number
  saves: number
}

const count = z.coerce.number().int().nonnegative()
const optionalCount = z.number().int().nonnegative().nullish().transform((value) => value ?? 0)

const statsSchema = z.object({ followerCount: count, heartCount: count, videoCount: count })

const userDetailSchema = z.object({
  statusCode: z.number().optional(),
  userInfo: z
    .object({
      user: z.object({
        secUid: z.string().min(1),
        nickname: z.string(),
        signature: z.string().default(''),
        avatarLarger: z.string(),
        privateAccount: z.boolean().default(false),
      }),
      stats: statsSchema,
      statsV2: statsSchema.optional(),
    })
    .optional(),
})

const playlistSchema = z.object({
  entries: z.array(
    z.object({
      id: z.string(),
      title: z.string().nullish(),
      description: z.string().nullish(),
      timestamp: z.number().int(),
      duration: z.number().nullish(),
      thumbnails: z.array(z.object({ id: z.string().optional(), url: z.string() })).nullish(),
      view_count: optionalCount,
      like_count: optionalCount,
      comment_count: optionalCount,
      repost_count: optionalCount,
      save_count: optionalCount,
    }),
  ),
})

export const parseProfileHtml = (html: string): Result<TikTokProfile> => {
  const script = html.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>(.*?)<\/script>/s)?.[1]
  if (!script) return failure('O TikTok não devolveu os dados do perfil. Tente de novo em alguns minutos.')

  let page: unknown
  try {
    page = JSON.parse(script)
  } catch {
    return failure('O TikTok devolveu um perfil ilegível. Tente de novo em alguns minutos.')
  }

  const scope = z.object({ __DEFAULT_SCOPE__: z.object({ 'webapp.user-detail': userDetailSchema }) }).safeParse(page)
  if (!scope.success) return failure('O TikTok mudou o formato do perfil. A leitura precisa ser ajustada.')

  const detail = scope.data.__DEFAULT_SCOPE__['webapp.user-detail']
  if (!detail.userInfo) {
    return MISSING_ACCOUNT_CODES.has(detail.statusCode ?? 0)
      ? failure('Conta não encontrada no TikTok. Confira se o @ está certo ou se a conta foi banida.')
      : failure(`O TikTok recusou a leitura do perfil (código ${detail.statusCode ?? 'desconhecido'}).`)
  }

  const { user, stats, statsV2 } = detail.userInfo
  const exact = statsV2 ?? stats
  return success({
    secUid: user.secUid,
    nickname: user.nickname,
    bio: user.signature,
    avatarUrl: user.avatarLarger,
    isPrivate: user.privateAccount,
    followers: exact.followerCount,
    likes: exact.heartCount,
    videoCount: exact.videoCount,
  })
}

export const parsePlaylist = (json: string): Result<TikTokVideo[]> => {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    return failure('A lista de vídeos veio ilegível.')
  }
  const playlist = playlistSchema.safeParse(raw)
  if (!playlist.success) return failure('O TikTok mudou o formato da lista de vídeos. A leitura precisa ser ajustada.')

  return success(
    playlist.data.entries.map((entry) => ({
      id: entry.id,
      description: entry.description ?? entry.title ?? '',
      postedAt: entry.timestamp,
      duration: entry.duration ? Math.round(entry.duration) : null,
      coverUrl: (entry.thumbnails?.find(({ id }) => id === 'cover') ?? entry.thumbnails?.[0])?.url ?? null,
      views: entry.view_count,
      likes: entry.like_count,
      comments: entry.comment_count,
      shares: entry.repost_count,
      saves: entry.save_count,
    })),
  )
}

export const fetchProfile = async (handle: string): Promise<Result<TikTokProfile>> => {
  try {
    const response = await fetch(`https://www.tiktok.com/@${handle}`, {
      headers: { 'user-agent': USER_AGENT, 'accept-language': 'pt-BR,pt;q=0.9' },
      signal: AbortSignal.timeout(30_000),
      cache: 'no-store',
    })
    if (!response.ok) return failure(`O TikTok respondeu com erro ${response.status}. Tente de novo em alguns minutos.`)
    return parseProfileHtml(await response.text())
  } catch (error) {
    console.error(`Falha ao abrir o perfil @${handle}`, error)
    return failure('Não consegui abrir o TikTok. Confira a internet e tente de novo.')
  }
}

interface CommandFailure {
  stdout: string
  stderr: string
}

const isCommandFailure = (error: unknown): error is CommandFailure =>
  error instanceof Error && 'stdout' in error && 'stderr' in error

/** Quando o TikTok corta a leitura no meio, o yt-dlp sai com erro mas entrega os vídeos que já leu. */
export const recoverPartialList = (stdout: string): TikTokVideo[] => {
  const partial = parsePlaylist(stdout)
  return partial.ok ? partial.value : []
}

export const fetchVideos = async (secUid: string, limit: number): Promise<Result<TikTokVideo[]>> => {
  try {
    const { stdout } = await run(
      ytDlpPath,
      [
        '--flat-playlist', '--dump-single-json', '--no-warnings',
        '--sleep-requests', SECONDS_BETWEEN_PAGES,
        '--playlist-end', String(limit),
        `tiktokuser:${secUid}`,
      ],
      { maxBuffer: 256 * 1024 * 1024, timeout: 120_000, windowsHide: true },
    )
    return parsePlaylist(stdout)
  } catch (error) {
    if (!isCommandFailure(error)) {
      console.error('Falha ao executar o yt-dlp', error)
      return failure('O leitor do TikTok não abriu. Feche o painel e rode pnpm dev de novo.')
    }
    const videos = recoverPartialList(error.stdout)
    console.warn(`O TikTok interrompeu a lista após ${videos.length} vídeos: ${error.stderr.trim()}`)
    if (videos.length > 0) return success(videos)
    return failure(
      error.stderr.includes('429')
        ? 'O TikTok limitou as leituras por enquanto. Tente de novo em alguns minutos.'
        : 'Li o perfil, mas o TikTok não liberou a lista de vídeos. Tente de novo em alguns minutos.',
    )
  }
}
