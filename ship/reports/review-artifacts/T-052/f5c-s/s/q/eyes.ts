// Review only: what a finger reaches in the whole app (drawn, not hidden, switched on). From hij/report.test.ts.
import { phone2, dice, step } from "../hij/phone2";
import { makeMessage } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
import { FRIEND } from "../hij/app";
import type { Host } from "../hij/mount";

export type Phone = Awaited<ReturnType<typeof phone2>>;
export const M = (n: number) => makeMessage(`m${n}`, `2026-12-24T00:0${n}:00.000Z`, FRIEND);
export const REPORTS = "POST /v1/reports";
export const BLOCKS = "POST /v1/blocks";
export const WORDS = "What happened? (optional)";
const EVENT = { nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} };
const same = (shown: string, label: string) => shown === label || shown === label[0]!.toUpperCase() + label;

export function eyes(t: Phone) {
  const seen = () => {
    const found: { host: Host; words: string }[] = [];
    const walk = (host: Host | string, off: boolean): void => {
      if (typeof host === "string") return;
      const styles = [host.props.style].flat(9).filter(Boolean) as { display?: string }[];
      const now = off || styles.some(({ display }) => display === "none");
      if (!now) found.push({ host, words: t.s.words(host).trim() });
      host.children.forEach((child) => walk(child, now));
    };
    t.s.hosts()[0]!.children.forEach((child) => walk(child, false));
    return found;
  };
  const buttons = () => seen().filter(({ host }) => typeof host.props.onClick === "function" && host.props.accessibilityState?.disabled !== true);
  const find = (label: string, index = 0) => buttons().filter(({ words }) => same(words, label)).at(index);
  const hit = (label: string, index = 0) => {
    const one = find(label, index);
    if (one === undefined) throw new Error(`nothing to tap: ${label} in ${buttons().map(({ words }) => words)}`);
    one.host.props.onClick(EVENT);
  };
  const tap = async (label: string, index = 0) => { hit(label, index); await step(10); };
  const field = (label: string) => seen().find(({ host }) => host.props.accessibilityLabel === label && typeof host.props.onChangeText === "function")?.host;
  const type = async (label: string, words: string) => { field(label)!.props.onChangeText(words); await step(10); };
  const texts = () => seen().filter(({ host }) => host.type === "#text").map(({ host }) => String(host.props.said)).filter((one) => one !== "");
  return { tap, hit, field, type, texts, text: () => texts().join(" | "), has: (label: string) => find(label) !== undefined, buttons: () => buttons().map(({ words }) => words) };
}
export async function chat(messages = [M(1), M(2), M(3)]) {
  const t = await phone2(dice(3)); t.w.messages = messages;
  await t.run(12_000);
  const e = eyes(t);
  await e.tap("calm_fox"); await step(100);
  const reports = () => t.bodies.filter(({ line }) => line === REPORTS).map(({ body }) => body);
  const blocks = () => t.bodies.filter(({ line }) => line === BLOCKS).map(({ body }) => body);
  return { t, e, reports, blocks, done: () => t.s.render(null) };
}
