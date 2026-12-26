import { describe, expect, it } from 'vitest'
import { validateCustomChannelProposalInput } from '../src/custom-channel-tool.js'

describe('custom image channel proposal', () => {
  it('normalizes a safe image proposal', () => {
    const result = validateCustomChannelProposalInput({ channel_id: 'agnes-ai', label: 'Agnes AI', base_url: 'https://api.example.com/v1/', model: 'image-2', custom_protocol: { generateBody: { prompt: '{{prompt}}' } } })
    expect(result.channelId).toBe('agnes-ai')
    expect(result.baseURL).toBe('https://api.example.com/v1')
    expect(result.customProtocol?.generateBody).toEqual({ prompt: '{{prompt}}' })
  })

  it('rejects reserved IDs, insecure URLs and secrets', () => {
    expect(() => validateCustomChannelProposalInput({ channel_id: 'default', label: 'Bad', base_url: 'https://example.com/v1', model: 'm' })).toThrow()
    expect(() => validateCustomChannelProposalInput({ channel_id: 'bad', label: 'Bad', base_url: 'http://example.com/v1', model: 'm' })).toThrow()
    expect(() => validateCustomChannelProposalInput({ channel_id: 'bad', label: 'sk-1234567890123456', base_url: 'https://example.com/v1', model: 'm' })).toThrow()
  })
})
