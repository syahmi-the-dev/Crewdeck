// The environment for programs Crewdeck starts (Claude Code, a terminal, the IDE): this server's, without its own
// secrets. A command an agent runs has no business with them. Same list in scripts/deskHost.mjs.
const OWN = /^OBSERVER_(TOKEN|DASHBOARD_KEY|DESK_HOST.*|LAUNCHER_PID)$/i

export function childEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !OWN.test(k))), ...extra }
}
