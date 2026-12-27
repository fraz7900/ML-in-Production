import { useContext, useEffect, useState } from "react";

import { Notice } from "./kit";
import { CoveredContext } from "./Underneath";
import { useSpoken } from "./useSpoken";

/**
 * An error that is there from the start, said on both systems: announced on iOS, and put into a live line that was there
 * for Android. After a deletion it can be the only news that the account is gone (F-T-052-115).
 */
export function SaidError({ text, good = false }: { text: string; good?: boolean }) {
  // What comes beneath another screen waits, and is drawn and said when it is seen, once (F-T-052-289).
  const covered = useContext(CoveredContext);
  const hidden = covered();
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    if (!hidden) setDrawn(true);
  }, [hidden]);
  useSpoken(drawn || !hidden ? text : null);
  return <Notice text={drawn ? text : null} tone={good ? "info" : "error"} live separateLines={good} />;
}
