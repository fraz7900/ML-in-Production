/**
 * A number in [0, 1) for spreading waiting times, so that phones that lost the server together do not come back together
 * (F-T-048-442). Nothing that a person sees or chooses depends on it.
 */
export const chance = (): number => Math.random();
