/**
 * Ambient typing for the `slots` service on the cordis Context.
 *
 * The host bundles the slot runtime internally, so the `declare module
 * '@deepseek-ai/cordis'` augmentation that used to reach this plugin through
 * older settings/conversation peers is no longer reliable. This local
 * declaration restores the `ctx.slots` face for exactly the surface this
 * plugin consumes: `register` (the SlotCore typed API, verbatim) plus
 * `inject` (declaration-lifetime effects). The rest of the runtime wrapper
 * (install/renderSlot/snapshot/...) is host-internal and intentionally not
 * mirrored. Slot keys stay `string`: the DSH 0.4 seats this plugin targets
 * ('plugins.bundle.config', 'conversation.chat.node', 'conversation.input.right',
 * 'main', and 'sidebar.panellist') arrive as plain strings. The legacy
 * `settings.plugin.item` registration remains for older hosts.
 */
import type { SlotCore } from '@deepseek-ai/dsh-client-ui-slots'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Slot registry provided by the DSH browser runtime (host-internal since 0.1.5). */
    slots: {
      register: SlotCore['register']
      inject(key: string, callback: () => (() => void) | Iterable<() => void>): () => void
    }
  }
}
