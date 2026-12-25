import { useEffect, useState } from "react";

import { Notice } from "./kit";
import { useSpoken } from "./useSpoken";

/**
 * An error that is there from the start, said on both systems: announced on iOS, and put into a live line that was there
 * for Android. After a deletion it can be the only news that the account is gone (F-T-052-115).
 */
export function SaidError({ text }: { text: string }) {
  const [drawn, setDrawn] = useState(false);
  useEffect(() => setDrawn(true), []);
  useSpoken(text);
  return <Notice text={drawn ? text : null} tone="error" live />;
}
