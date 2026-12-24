// Listen on this machine only, however the server is started: Nitro's own default is every network address. It reads
// NITRO_HOST after the plugins have run. OBSERVER_ALLOW_NETWORK=1 leaves the choice to HOST / NITRO_HOST.
export default defineNitroPlugin(() => {
  if (!import.meta.dev && process.env.OBSERVER_ALLOW_NETWORK !== '1') process.env.NITRO_HOST = '127.0.0.1'
})
