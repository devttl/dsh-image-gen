import { useEffect, useState } from 'react'
import { Check, Sparkles } from 'lucide-react'
import { pickLocaleText, type UiLanguage } from './locale-language.js'
import { openAICompatKeyRef, resolveModelExclusions, type OpenAICompatChannel } from '../shared.js'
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
      const previous = current.find(item => item.id === proposal.channelId)
      const proposedDefault = proposal.model.trim()
      // Only the default model is explicitly re-selected by saving this card.
      // Optional recommendations the user already removed stay removed.
      const excludedModels = resolveModelExclusions(previous?.excludedModels, [proposedDefault])
      const excluded = new Set(excludedModels)
      const models = [...new Set([proposedDefault, ...(proposal.models ?? [])].map(value => value.trim()).filter(Boolean))]
        .filter(value => !excluded.has(value))
      const channel: OpenAICompatChannel = {
        ...(previous ?? { id: proposal.channelId, label: proposal.label, keyRef, baseURL: proposal.baseURL, model: proposedDefault }),
        id: proposal.channelId,
        label: proposal.label,
        keyRef,
        baseURL: proposal.baseURL,
        model: proposedDefault,
        models,
        editModel: proposal.editModel ?? '',
        ...(proposal.customProtocol === undefined ? {} : { customProtocol: proposal.customProtocol }),
      }
      if (proposal.customProtocol === undefined) delete channel.customProtocol
      if (excludedModels.length > 0) channel.excludedModels = excludedModels
      else delete channel.excludedModels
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

/**
 * Group heading with a self-contained "Ask AI to adapt a new provider" trigger
 * and inline step-by-step callout so clicking gives immediate local feedback.
 */
export function AskAiCompatGroupHeader({
  title,
  count,
  mode,
  lang,
}: {
  title: string
  count: number
  mode: 'image' | 'video'
  lang: UiLanguage
}) {
  const zh = lang === 'zh'
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  const [docInput, setDocInput] = useState('')

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2500)
    return () => clearTimeout(timer)
  }, [copied])

  const basePrompt = zh
    ? (mode === 'video'
      ? '请帮我用 propose_custom_channel 接入一个新的自定义视频生成渠道（video_model + video_protocol）。以下是厂商文档链接或 curl 示例：\n'
      : '请帮我用 propose_custom_channel 接入一个新的自定义生图渠道。以下是厂商文档链接或 curl 示例：\n')
    : (mode === 'video'
      ? 'Please configure a custom video generation provider in dsh-image-gen using propose_custom_channel (video_model + video_protocol). Here is the provider docs URL or curl example:\n'
      : 'Please configure a custom image generation provider in dsh-image-gen using propose_custom_channel. Here is the provider docs URL or curl example:\n')
  const trimmedDoc = docInput.trim()
  const fullPrompt = trimmedDoc.length > 0 ? `${basePrompt}${trimmedDoc}` : basePrompt

  const copyPrompt = async (): Promise<void> => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(fullPrompt)
      setCopied(true)
      setCopyFailed(false)
    } catch {
      setCopied(false)
      setCopyFailed(true)
    }
  }

  return (
    <>
      <div className="dsh-ig-provider-group-head">
        <span className="dsh-ig-section-title">{title}</span>
        <span className="dsh-ig-count">{count}</span>
        <button
          type="button"
          className={`dsh-ig-btn-secondary dsh-ig-ai-trigger${copied ? ' dsh-ig-ai-trigger-copied' : ''}`}
          aria-expanded={open}
          onClick={() => {
            setOpen(true)
            void copyPrompt()
          }}
        >
          {copied ? (
            <>
              <Check size={13} aria-hidden="true" />
              <span>{pickLocaleText(lang, { zh: '已复制，去对话粘贴', en: 'Copied! Paste in chat', fr: 'Copié ! Collez dans le chat', ru: 'Скопировано! Вставьте в чат' })}</span>
            </>
          ) : (
            <>
              <Sparkles size={13} aria-hidden="true" />
              <span>{pickLocaleText(lang, { zh: '让 AI 自动适配新渠道', en: 'Ask AI to add provider', fr: "Demander à l'IA d'ajouter un canal", ru: 'Попросить ИИ добавить канал' })}</span>
            </>
          )}
        </button>
      </div>
      {open ? (
        <div className="dsh-ig-ai-guide" role="region" aria-label={zh ? 'AI 自动适配指引' : 'AI setup guide'}>
          <div className="dsh-ig-ai-guide-head">
            <strong>
              {copied
                ? (zh ? '✓ 引导词已复制到剪贴板' : '✓ Prompt copied to clipboard')
                : copyFailed
                  ? (zh ? '无法自动复制，请点击下方文本框手动复制' : 'Auto-copy unavailable — copy the prompt below manually')
                  : (zh ? '按下面 2 步让 AI 帮你接新渠道' : 'Follow 2 quick steps to connect a provider')}
            </strong>
            <button type="button" className="dsh-ig-btn-secondary" onClick={() => setOpen(false)}>
              {zh ? '收起' : 'Close'}
            </button>
          </div>
          <ol className="dsh-ig-ai-guide-steps">
            <li>
              {zh
                ? '可选：先在下面贴入厂商文档链接或 curl 示例，一键拼出完整指令。'
                : 'Optional: paste the provider docs URL or curl example below to build the full prompt.'}
            </li>
            <li>
              {zh
                ? <>点击左侧 <strong>新会话</strong>（或打开任意对话），按 <code>Ctrl+V</code> 粘贴并发送；AI 会弹出接入卡片，在卡片里填 Key 保存即可。</>
                : <>Click <strong>New session</strong> on the left (or open any chat), paste with <code>Ctrl+V</code>, and send. Enter your API key inside the setup card.</>}
            </li>
          </ol>
          <input
            className="dsh-ig-input"
            value={docInput}
            onChange={event => setDocInput(event.target.value)}
            placeholder={zh ? '可选：粘贴文档链接（如 https://...）或 curl 示例' : 'Optional: paste docs URL (https://...) or curl example'}
          />
          <textarea
            className="dsh-ig-input dsh-ig-ai-guide-preview"
            aria-label={zh ? '生成的完整指令预览（只读）' : 'Generated prompt preview (read-only)'}
            disabled={!copyFailed}
            readOnly={copyFailed}
            rows={3}
            value={fullPrompt}
            onClick={copyFailed ? event => (event.target as HTMLTextAreaElement).select() : undefined}
          />
          <div className="dsh-ig-row-buttons">
            <button type="button" className="dsh-ig-save" onClick={() => { void copyPrompt() }}>
              {copied
                ? (zh ? '✓ 已复制' : '✓ Copied')
                : (trimmedDoc.length > 0 ? (zh ? '复制完整指令' : 'Copy full prompt') : (zh ? '重新复制' : 'Copy again'))}
            </button>
          </div>
        </div>
      ) : null}
    </>
  )
}
