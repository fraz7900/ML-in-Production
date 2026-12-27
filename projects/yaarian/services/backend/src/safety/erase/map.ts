type Disposition = "goes" | "emptied" | "reset" | "stays" | "barred" | "retained" | "operational";
type Step = "chat" | "profile" | "consent" | "calls" | "requests" | "final" | "closing" | "receipts" | "practice";
type Statistics = "off" | "sampled";

type EraseTable = {
  disposition: Disposition;
  reason: string;
  emptiedBy: Step | null;
  countBeforeFinish: boolean;
  columns: readonly (readonly [
    names: readonly string[], disposition: Disposition, reason: string,
    statistics?: Statistics,
  ])[];
  foreignKeys?: Record<string, readonly [link: string, disposition: Disposition, reason: string]>;
  expressions?: Record<string, readonly [statistics: Statistics, reason: string]>;
};

export const eraseMap: Readonly<Record<string, EraseTable>> = {};
