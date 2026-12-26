import type { ConnectionTrustRequest } from '@deepseek-ai/dsh-client-connection'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import type { IncomingMessage, ServerResponse } from 'node:http'

/** The HTTP status a rejected admission carries; `undefined` admits the request (DSH 0.4 `PeerAdmission`). */
export type WebAdmission = (request: ConnectionTrustRequest) => 401 | 403 | 503 | undefined

/** Preserve hosts without connection admission unless the operator opts in. */
export function resolveWebAdmission(check: WebAdmission | undefined, required: boolean): WebAdmission | undefined {
  return check ?? (required ? () => 503 : undefined)
}

// DSH >= 0.2 passes the authenticated Peer to the route. When a dispatcher
// calls the handler without one, the admission callback decides (or fails
// closed under `requireHostAdmission`).
type ProtectedWebRoute = Omit<WebRoute, 'handler'> & {
  auth: 'required'
  handler: (req: IncomingMessage, res: ServerResponse, peer?: { readonly signal: AbortSignal }) => ReturnType<WebRoute['handler']>
}

export function withWebAdmission(route: WebRoute, admission: () => WebAdmission | undefined): ProtectedWebRoute {
  return {
    ...route,
    auth: 'required',
    handler: (req, res, peer) => {
      let rejection: number | undefined
      if (peer !== undefined) {
        if (peer.signal.aborted) rejection = 401
      } else {
        try {
          rejection = admission()?.(req)
        } catch { rejection = 503 }
      }
      if (rejection === undefined) return route.handler(req, res)
      res.writeHead(rejection, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error: rejection === 401 ? 'unauthorized' : 'forbidden' }))
    },
  }
}
