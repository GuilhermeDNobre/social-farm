import { describe, expect, it } from 'vitest'
import { type AgentLogEntry, agentLogReader } from '@/lib/agent-log'

const said = (block: object): object => ({ type: 'assistant', message: { content: [block] } })
const text = (value: unknown): object[] => [{ type: 'text', text: JSON.stringify(value) }]

/** Chama a ferramenta e devolve o que o log mostra quando a resposta chega. */
const tool = (name: string, input: object, content: unknown, is_error = false): AgentLogEntry | undefined => {
  const read = agentLogReader()
  expect(read(said({ type: 'tool_use', id: 'a', name: `mcp__ugc__${name}`, input }), 4)).toEqual([])
  return read({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', content, is_error }] } }, 5)[0]
}

describe('log do Claude', () => {
  it('mostra o que o agente disse e só as notas do relatório final', () => {
    const read = agentLogReader()
    expect(read(said({ type: 'text', text: 'Vou abrir o perfil.' }), 5)).toEqual([{ at: 5, kind: 'message', text: 'Vou abrir o perfil.' }])
    const report = said({ type: 'tool_use', id: 'r', name: 'StructuredOutput', input: { handle: 'bia', notes: 'Tudo certo' } })
    expect(read(report, 5)).toEqual([{ at: 5, kind: 'message', text: 'Relatório: Tudo certo' }])
    expect(read({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'r', content: 'ok' }] } }, 5)).toEqual([])
  })

  it('resume as ferramentas, sem guardar a imagem, e destaca as que falharam', () => {
    expect(tool('ver', {}, [{ type: 'image', source: { data: 'x'.repeat(5000) } }, { type: 'text', text: '[Image: source: /tmp/1.png]' }])).toEqual({ at: 5, kind: 'tool', text: 'ver() → imagem' })
    const read = { conta: 'bia', rede: 'TikTok', segundosRestantes: 99, tela: [['button', '@nina', null, {}], ['image', null, null, {}], ['text', 'Mala pronta', null, {}]] }
    expect(tool('ler', {}, text(read))?.text).toBe('ler() → faltam 99 s · @nina | Mala pronta')
    expect(tool('tocar', { alvo: 'Perfil' }, 'Toque indisponível.', true)).toEqual({ at: 5, kind: 'error', text: 'tocar(Perfil) → Toque indisponível.' })
  })

  it('marca o perfil selecionado no Instagram sem exibir os valores dos outros campos', () => {
    const tela = [['button', 'Perfil do Instagram, bia', 'selecionado'], ['button', 'Perfil do Instagram, ana', null], ['text_field', 'Campo', 'rascunho']]
    expect(tool('ler', {}, text({ tela }))?.text).toBe('ler() → Perfil do Instagram, bia (selecionado) | Perfil do Instagram, ana | Campo')
  })

  it('explica o tempo nulo antes de confirmar o perfil', () => {
    expect(tool('tempo', {}, text({ segundosRestantes: null }))?.text).toBe('tempo() → cronômetro não iniciado')
  })

  it('registra a falha da sessão, corta textos longos e ignora o resto', () => {
    const read = agentLogReader()
    expect(read({ type: 'result', subtype: 'success', is_error: true, result: 'sem limite' }, 5)).toEqual([{ at: 5, kind: 'error', text: 'sem limite' }])
    expect(read({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['caiu'] }, 5)[0]?.text).toBe('caiu')
    expect(tool('ler', {}, 'a'.repeat(9000))?.text).toHaveLength(1501)
    expect(read({ type: 'result', subtype: 'success', is_error: false, result: 'ok' }, 5)).toEqual([])
    expect(read({ type: 'system', subtype: 'init' }, 5)).toEqual([])
  })
})
