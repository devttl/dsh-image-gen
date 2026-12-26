import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { validateCustomImageProtocol, type CustomImageProtocol } from './custom-image-protocol.js'

export const CUSTOM_CHANNEL_PROPOSAL_KIND = 'dsh-custom-channel-proposal'

export interface CustomChannelProposal {
  proposalId: string
  revision: number
  channelId: string
  label: string
  baseURL: string
  model?: string
  models?: string[]
  editModel?: string
  apiKeyUrl?: string
  customProtocol?: CustomImageProtocol
  notes?: string
}

export interface CustomChannelProposalArgs {
  proposal_id?: string
  revision?: number
  channel_id: string
  label: string
  base_url: string
  model: string
  models?: string[]
  edit_model?: string
  api_key_url?: string
  custom_protocol?: Record<string, unknown>
  notes?: string
}

const CHANNEL_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/
const RESERVED_CHANNEL_IDS = new Set(['default', 'modelgo'])
const SECRET_PATTERN = /\b(?:sk-[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{20,})\b/

function assertNoSecret(value: string, field: string): void {
  if (SECRET_PATTERN.test(value)) throw new Error(`${field} must not contain an API key; enter keys directly in the setup card.`)
}

function validateBaseURL(raw: string): string {
  const parsed = new URL(raw.trim())
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname.toLowerCase())
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && loopback)) throw new Error('base_url must use https:// (http:// is allowed only for localhost)')
  if (parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error('base_url must not contain credentials, query parameters, or fragments')
  return parsed.href.replace(/\/+$/, '')
}

export function validateCustomChannelProposalInput(args: CustomChannelProposalArgs): CustomChannelProposal {
  const channelId = args.channel_id.trim().toLowerCase()
  if (!CHANNEL_ID_RE.test(channelId)) throw new Error('channel_id must match /^[a-z0-9][a-z0-9_-]{0,47}$/')
  if (RESERVED_CHANNEL_IDS.has(channelId)) throw new Error(`channel_id "${channelId}" is reserved`)
  const label = args.label.trim()
  const model = args.model.trim()
  if (!label || label.length > 64) throw new Error('label must be 1–64 characters')
  if (!model || model.length > 128) throw new Error('model must be 1–128 characters')
  const baseURL = validateBaseURL(args.base_url)
  for (const [value, field] of [[label, 'label'], [model, 'model'], [baseURL, 'base_url']] as const) assertNoSecret(value, field)
  const models = [...new Set([model, ...(args.models ?? []).map(item => item.trim()).filter(Boolean)])]
  const editModel = args.edit_model?.trim() || undefined
  const apiKeyUrl = args.api_key_url?.trim() || undefined
  if (apiKeyUrl !== undefined) {
    const parsed = new URL(apiKeyUrl)
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error('api_key_url must use https:// without credentials')
  }
  const customProtocol = args.custom_protocol === undefined ? undefined : validateCustomImageProtocol(args.custom_protocol)
  const notes = args.notes?.trim().slice(0, 300) || undefined
  if (notes !== undefined) assertNoSecret(notes, 'notes')
  const proposalId = args.proposal_id && /^[a-f0-9-]{36}$/.test(args.proposal_id) ? args.proposal_id : randomUUID()
  const revision = Number.isInteger(args.revision) && (args.revision ?? 0) > 0 ? args.revision! : 1
  return { proposalId, revision, channelId, label, baseURL, model, models, ...(editModel ? { editModel } : {}), ...(apiKeyUrl ? { apiKeyUrl } : {}), ...(customProtocol ? { customProtocol } : {}), ...(notes ? { notes } : {}) }
}

export function registerCustomChannelTool(ctx: Context): void {
  ctx.tools.register(defineTool({
    name: 'propose_custom_channel',
    description: 'Present an interactive setup card for a custom OpenAI-compatible or declarative JSON HTTP image provider. Never include an API key in chat; the user enters it locally in the card.',
    parameters: {
      proposal_id: { type: 'string' }, revision: { type: 'integer' }, channel_id: { type: 'string', required: true },
      label: { type: 'string', required: true }, base_url: { type: 'string', required: true }, model: { type: 'string', required: true },
      models: { type: 'array', items: { type: 'string' } }, edit_model: { type: 'string' }, api_key_url: { type: 'string' },
      custom_protocol: { type: 'object', additionalProperties: true }, notes: { type: 'string' },
    },
    output: { schema: { type: 'object', additionalProperties: false, properties: { proposal_id: { type: 'string', required: true }, revision: { type: 'integer', required: true }, proposal: { type: 'object', additionalProperties: true, required: true }, message: { type: 'string', required: true } } }, render: (_args, value) => [{ type: 'text' as const, text: JSON.stringify(value) }], presentationMeta: (_args, value) => ({ kind: CUSTOM_CHANNEL_PROPOSAL_KIND, proposalId: value.proposal_id, revision: value.revision, proposal: value.proposal }) },
    async execute(rawArgs) {
      const proposal = validateCustomChannelProposalInput(rawArgs as unknown as CustomChannelProposalArgs)
      return { proposal_id: proposal.proposalId, revision: proposal.revision, proposal: JSON.parse(JSON.stringify(proposal)), message: 'Show the setup card and ask the user to enter the API key there. Do not repeat the full protocol JSON in chat.' }
    },
  }))
}
