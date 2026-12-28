import { observedUseRankSql } from "../../auth/replace.js";

const marks = "ARRAY['no', 'answered', 'reached']";
const storedRank = `array_position(${marks}, a.used)`;
export const useMarkNeedsRaiseSql = `(${observedUseRankSql}) > ${storedRank}`;
export const raisedUseMarkSql = `(${marks})[GREATEST(${storedRank}, (${observedUseRankSql}))]`;
