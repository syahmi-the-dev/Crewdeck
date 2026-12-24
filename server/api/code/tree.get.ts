// The code panel's folder tree, one level at a time: ?dir=<absolute folder> → [{name, dir}], folders first.
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  return listDir(codePath(getQuery(event).dir))
})
