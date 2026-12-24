// Which system the dashboard runs on (browser and server are the same machine): only for names and key labels.
export const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform)
export const systemName = isMac ? 'macOS' : 'Windows'
export const fileManager = isMac ? 'Finder' : 'Explorer'
