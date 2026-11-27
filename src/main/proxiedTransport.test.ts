import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const networkFetchMock = vi.hoisted(() => vi.fn())

vi.mock('./networkRequest', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./networkRequest')>()
  return { ...actual, networkFetch: networkFetchMock }
})

import { ModelReasoningCatalog } from './modelReasoningCatalog'

beforeEach(() => {
  networkFetchMock.mockReset()
  // If a call site regresses to the global fetch, fail here rather than reach
  // the network.
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('global fetch must not be used') }))
})
afterEach(() => vi.unstubAllGlobals())

describe('default transport for the reasoning catalog', () => {
  it('refreshes the reasoning catalog through the proxied transport', async () => {
    networkFetchMock.mockResolvedValueOnce(new Response('{}', { status: 503 }))
    await new ModelReasoningCatalog().refresh(true)
    expect(networkFetchMock).toHaveBeenCalledTimes(1)
    expect(networkFetchMock.mock.calls[0][0]).toBe('https://models.dev/api.json')
  })
})
