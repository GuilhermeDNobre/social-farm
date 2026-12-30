// Executa uma fila do iPhone fora do painel, para ela continuar se o painel fechar ou reiniciar.
import './alias.mjs'

const { keepAwake } = await import('../src/server/system.ts')
const { runBatch } = await import('../src/server/iphone-runner.ts')
keepAwake()
await runBatch(process.argv[2])
