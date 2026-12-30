export interface AgentLogEntry {
  at: number
  kind: 'message' | 'tool' | 'error'
  text: string
}

const MAX_TEXT = 1500

interface ToolContent {
  type: string
  text?: string
}

interface Block {
  type?: string
  text?: string
  id?: string
  name?: string
  input?: object
  tool_use_id?: string
  is_error?: boolean
  content?: string | ToolContent[]
}

interface AgentEvent {
  type?: string
  subtype?: string
  is_error?: boolean
  result?: string
  errors?: string[]
  message?: { content?: string | Block[] }
}

type Entry = Omit<AgentLogEntry, 'at'>

const readJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    // Nem todo texto do Claude é JSON; quem chama usa o original.
    return text
  }
}

/** A resposta final vem no formato do relatório; para ler, só as notas interessam. */
const messageText = (text: string): string => {
  const value = readJson(text)
  return typeof value === 'object' && value !== null && 'notes' in value ? `Relatório: ${String(value.notes)}` : text
}

interface BridgeOutput {
  /** Papel, texto, valor e posição de cada item da tela. */
  tela?: [string, string | null, ...unknown[]][]
  autor?: string
  segundosRestantes?: number | null
}

/** A ponte repete a conta e a rede em toda resposta; aqui fica só o que muda. */
const outputText = (value: unknown): string => {
  if (typeof value !== 'object' || value === null) return String(value)
  // O Claude às vezes entrega a captura embrulhada em texto.
  if ('content' in value) return 'imagem'
  const { tela, autor, segundosRestantes }: BridgeOutput = value
  if (segundosRestantes === null && !tela) return 'cronômetro não iniciado'
  const labels = tela?.map(([, label, value]) => label && value === 'selecionado' ? `${label} (selecionado)` : label)
    .filter(Boolean).join(' | ')
  return [autor, typeof segundosRestantes === 'number' && `faltam ${segundosRestantes} s`, labels].filter(Boolean).join(' · ')
}

/** As imagens ficam de fora: cada captura tem mais de 1 MB. */
const toolText = (name: string, args: object, content: Block['content']): string => {
  const values = Object.values(args).map(String).join(', ')
  const blocks = typeof content === 'string' ? [{ type: 'text', text: content }] : content ?? []
  // O Claude Code acrescenta à imagem um texto com o caminho da cópia dele, que não interessa aqui.
  const output = blocks.some(({ type }) => type === 'image')
    ? 'imagem'
    : blocks.map(({ text }) => outputText(readJson(text ?? ''))).join(' ')
  return `${name}(${values})${output ? ` → ${output}` : ''}`
}

const REPORT_TOOL = 'StructuredOutput'
const shorten = (text: string): string => text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text

/**
 * Traduz as linhas de `claude --output-format stream-json`. A chamada e a resposta de uma ferramenta chegam
 * em linhas separadas, então cada sessão precisa do próprio leitor. Linhas sem interesse viram uma lista vazia.
 */
export const agentLogReader = (): ((event: object, at: number) => AgentLogEntry[]) => {
  const calls = new Map<string, { name: string; input: object }>()

  const blockEntry = (block: Block): Entry | null => {
    if (block.type === 'text') return { kind: 'message', text: messageText(block.text ?? '') }
    if (block.type === 'tool_use') {
      const { id = '', name = '', input = {} } = block
      if (name === REPORT_TOOL) return { kind: 'message', text: messageText(JSON.stringify(input)) }
      calls.set(id, { name: name.replace(/^mcp__ugc__/, ''), input })
      return null
    }
    const call = calls.get(block.tool_use_id ?? '')
    if (block.type !== 'tool_result' || !call) return null
    calls.delete(block.tool_use_id ?? '')
    return { kind: block.is_error ? 'error' : 'tool', text: toolText(call.name, call.input, block.content) }
  }

  const entriesOf = ({ type, subtype, is_error, result, errors, message }: AgentEvent): (Entry | null)[] => {
    if (type === 'result') {
      // Uma falha da API chega com subtype "success" e is_error verdadeiro.
      if (!is_error && subtype === 'success') return []
      return [{ kind: 'error', text: errors?.join(' ') || result || 'Falha no Claude.' }]
    }
    if ((type !== 'assistant' && type !== 'user') || !Array.isArray(message?.content)) return []
    return message.content.map(blockEntry)
  }

  return (event, at) => entriesOf(event)
    .filter((entry): entry is Entry => !!entry?.text)
    .map(({ kind, text }) => ({ at, kind, text: shorten(text) }))
}
