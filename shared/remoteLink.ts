// Remote Control's connection to claude.ai, as Claude Code reports it. It reconnects by itself after a short break; when
// it gives up it prints a `bridge_state` line, and a later one when the link came back after all. Used by the server and
// by the chat host, which remembers the state while the server restarts.

/** Why it is gone. `dropped`: the connection was lost. `elsewhere`: the session was taken over or ended there. `policy`: not allowed any more. */
export type RemoteLost = 'dropped' | 'elsewhere' | 'policy'
export interface RemoteLink { url: string, epoch?: number, lost: RemoteLost | null }

/** From Claude Code's answer to the control request `remote_control`; null when it gave no link. */
export function remoteLink(answer: any): RemoteLink | null {
  if (typeof answer?.session_url !== 'string') return null
  return { url: answer.session_url, epoch: typeof answer.bridge_epoch === 'number' ? answer.bridge_epoch : undefined, lost: null }
}

/** The link after a `bridge_state` line. The same object comes back when the line changes nothing: the first `ready` and
 *  `connected`, or news about an earlier connection (another `bridge_epoch`). */
export function afterBridgeState(link: RemoteLink | null, m: any): RemoteLink | null {
  if (!link || (m?.bridge_epoch !== undefined && link.epoch !== undefined && m.bridge_epoch !== link.epoch)) return link
  const lost = m?.state === 'policy_disabled' ? 'policy' : m?.state === 'failed' ? (m.failure_kind === 'ended_elsewhere' ? 'elsewhere' : 'dropped')
    : m?.state === 'connected' ? null : link.lost
  return lost === link.lost ? link : { ...link, lost }
}
