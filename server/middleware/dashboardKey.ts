// Before every route: does this browser hold the dashboard's cookie? (server/utils/dashboardKey.ts)
export default defineEventHandler(event => checkDashboardKey(event))
