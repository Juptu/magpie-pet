import bridge from './bridge.cjs'
import { createRequire } from 'node:module'
import { attach } from './adapter.mjs'

const pairing = createRequire(import.meta.url)('./pairing.json')

export const inject = ['sessionController', 'agents', 'sessionTitle']

export function apply(ctx) {
  ctx.effect(() => {
    const link = bridge.connect('dsh', undefined, pairing)
    const adapter = attach(ctx, link)
    return () => adapter.close()
  })
}
