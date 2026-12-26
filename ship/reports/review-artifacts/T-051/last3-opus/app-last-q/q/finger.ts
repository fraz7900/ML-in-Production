// Review only: a finger as React Native 0.88 tells it. For each native event the renderer first runs the responder plugin
// (onResponder...), then bubbles the raw event (onTouch...): ReactFabric-prod.js, plugin order, lines 1208-1216.
// A screen reader sends only onClick. `props` are those of the host view that Pressable draws.
export type Props = Record<string, any>;
const RECT = { measure: (done: (...at: number[]) => void) => done(0, 0, 100, 100, 10, 10) };
const at = (x: number) => ({ persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined, currentTarget: RECT, nativeEvent: { pageX: x, pageY: 50 } });
const IN = 40;
const OUT = 400;

/** One finger on a view; `get` gives the props that are drawn at that moment. */
export function finger(get: () => Props) {
  const down = () => {
    const p = get();
    if (!(p.onStartShouldSetResponder?.() ?? false)) throw new Error("takes no touch");
    p.onResponderGrant(at(IN));
    p.onTouchStart?.(at(IN));
  };
  return {
    down,
    off: () => { const p = get(); p.onResponderMove(at(OUT)); p.onTouchMove?.(at(OUT)); },
    on: () => { const p = get(); p.onResponderMove(at(IN)); p.onTouchMove?.(at(IN)); },
    up: (x = IN) => { const p = get(); p.onResponderRelease(at(x)); p.onTouchEnd?.(at(x)); },
    upOutside: () => { const p = get(); p.onResponderRelease(at(OUT)); p.onTouchEnd?.(at(OUT)); },
    /** The system takes the touch away (a scroll, a call, the notification shade). */
    cancel: () => { const p = get(); p.onResponderTerminate(at(IN)); p.onTouchCancel?.(at(IN)); },
    /** Another part of the app takes the touch over; the finger is lifted later. */
    takenOver: () => { const p = get(); p.onResponderTerminate(at(IN)); p.onTouchEnd?.(at(IN)); },
    /** A second finger on the same view: no new grant. */
    second: () => get().onTouchStart?.(at(IN)),
    secondUp: () => get().onTouchEnd?.(at(IN)),
  };
}
/** Pressability drops a click whose target is a child, so both are the same here. */
export const readerClick = (props: Props) => props.onClick({ ...at(IN), target: RECT });
