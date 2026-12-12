// Telling the game's router that our screen is up. Before 0.40 each screen did it for itself and the
// router gave up on one that didn't; from 0.40 the game does it for every ordinary route
// (services/routeReadiness.js), and turns away a second call that has no transition id.
export function gameAcknowledgesRoutes(router) {
  return typeof router?._clearVueHandoff === "function"
}

export async function acknowledgeRoute(router, routeMounted) {
  if (gameAcknowledgesRoutes(router)) return { success: true, byGame: true }
  const result = await routeMounted(router?._pendingCanonicalRoute || "jbeamForge")
  if (result?.success && router) router._pendingCanonicalRoute = null
  return result
}
