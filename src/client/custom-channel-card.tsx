import { useState } from 'react'
import { openAICompatKeyRef, type OpenAICompatChannel } from '../shared.js'
import { writeSetting } from './settings-write.js'

export const CUSTOM_CHANNEL_PROPOSAL_KIND = 'dsh-custom-channel-proposal'

type EventLike = { type: string; seq: number; data: Record<string, unknown> }
type MatchLike = { event: EventLike }
type ContextLike<State> = { key: string; id: string; state?: State }

export interface CustomChannelProposalData {
  proposalId: string
  revision: number
  channelId: string
  label: string
  baseURL: string
  model: string
  models?: string[]
  editModel?: string
  apiKeyUrl?: string
  customProtocol?: Record<string, unknown>
  notes?: string
}
interface ProposalState { proposalId: string; revision: number; seq: number; proposal: CustomChannelProposalData }
interface Scope { getSnapshot(): { writable?: boolean; value?: { openaiCompatChannels?: OpenAICompatChannel[] } }; set(field: string, value: unknown): Promise<boolean | void> }
interface Credentials { set(ref: string, value: string): Promise<{ ok: boolean; error?: { message?: string } }> }

function parseProposal(event: EventLike): ProposalState | undefined {
  if (!['tool/result', 'tool/ptc-dispatch'].includes(event.type) || event.data.isError) return undefined
  const meta = event.data.meta as { kind?: string; proposalId?: string; revision?: number; proposal?: unknown } | undefined
  const raw = meta?.kind === CUSTOM_CHANNEL_PROPOSAL_KIND ? meta.proposal : undefined
  const proposal = raw as Partial<CustomChannelProposalData> | undefined
  if (typeof proposal?.proposalId === 'string' && typeof proposal.revision === 'number' && typeof proposal.channelId === 'string' && typeof proposal.label === 'string' && typeof proposal.baseURL === 'string' && typeof proposal.model === 'string') {
    return { proposalId: proposal.proposalId, revision: proposal.revision, seq: event.seq, proposal: proposal as CustomChannelProposalData }
  }
  return undefined
}

export const customChannelProposalDefinition = {
  kind: CUSTOM_CHANNEL_PROPOSAL_KIND,
  target: 'chat' as const,
  match(event: EventLike) { const parsed = parseProposal(event); return parsed ? { id: parsed.proposalId, role: 'start' as const } : null },
  start(_context: ContextLike<ProposalState>, match: MatchLike) { return parseProposal(match.event)! },
  update(context: ContextLike<ProposalState> & { state: ProposalState }, match: MatchLike) { const next = parseProposal(match.event); return next && next.revision >= context.state.revision ? next : context.state },
  buildViewNode(context: ContextLike<ProposalState>) { if (!context.state) return null; return { key: context.key, id: context.id, kind: CUSTOM_CHANNEL_PROPOSAL_KIND, target: 'chat', location: { kind: 'session' }, anchorSeq: context.state.seq, visibility: 'visible', data: context.state } },
}

export function CustomChannelProposalCard(props: { node: { data: ProposalState }; scope: Scope; credentials: Credentials }) {
  const proposal = props.node.data.proposal
  const [key, setKey] = useState('')
  const [status, setStatus] = useState('')
  const [saving, setSaving] = useState(false)
  const save = async () => {
    setSaving(true); setStatus('')
    try {
      const keyRef = openAICompatKeyRef(proposal.channelId)
      const current = props.scope.getSnapshot().value?.openaiCompatChannels ?? []
      const channel: OpenAICompatChannel = { id: proposal.channelId, label: proposal.label, keyRef, baseURL: proposal.baseURL, model: proposal.model, models: proposal.models ?? [], editModel: proposal.editModel ?? '', ...(proposal.customProtocol === undefined ? {} : { customProtocol: proposal.customProtocol }) }
      const next = [...current.filter(item => item.id !== proposal.channelId), channel]
      await writeSetting(props.scope, 'openaiCompatChannels', next, 'Could not save custom channel settings')
      if (key.trim()) { const result = await props.credentials.set(keyRef, key.trim()); if (!result.ok) throw new Error(result.error?.message ?? 'Could not save API key') }
      setKey(''); setStatus('Saved')
    } catch (error) { setStatus(error instanceof Error ? error.message : String(error)) } finally { setSaving(false) }
  }
  return <div className="dsh-ig-custom-channel-card" data-proposal-id={proposal.proposalId}>
    <strong>{proposal.label}</strong><div>{proposal.baseURL}</div><div>{proposal.model}</div>
    <label>API Key<input type="password" value={key} onChange={event => setKey(event.target.value)} placeholder="Enter key locally" disabled={saving} /></label>
    <button type="button" onClick={() => void save()} disabled={saving || props.scope.getSnapshot().writable === false}>{saving ? 'Saving…' : 'Save channel'}</button>
    {status && <span role="status">{status}</span>}
  </div>
}
