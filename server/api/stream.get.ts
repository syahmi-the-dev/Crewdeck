// Server-Sent Events: pushes session and activity updates to the open pages.
export default defineEventHandler(async (event) => {
  requireDashboardRead(event)
  const stream = createEventStream(event)
  const off = subscribe((msg) => {
    stream.push({ event: msg.type, data: JSON.stringify(msg.payload) }).catch(() => {})
  })
  const beat = setInterval(() => {
    stream.push({ event: 'ping', data: String(Date.now()) }).catch(() => {})
  }, 15_000)
  stream.onClosed(async () => {
    clearInterval(beat)
    off()
    await stream.close()
  })
  // Send something at once so the browser marks the stream as open.
  setTimeout(() => stream.push({ event: 'hello', data: String(Date.now()) }).catch(() => {}), 10)
  return stream.send()
})
