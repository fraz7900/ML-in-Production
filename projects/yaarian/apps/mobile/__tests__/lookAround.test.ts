// T-054 L2: tests for disabled buttons, field focus, checkboxes, button kinds, settings tiles and 2x font scaling.
import React from "react";
import { PixelRatio, ScrollView, StyleSheet, Text, TextInput } from "react-native";

import { ConfirmScreen } from "../src/screens/ConfirmScreen";
import { DeleteScreen } from "../src/screens/DeleteScreen";
import { SettingsHome } from "../src/screens/NotYet";
import { ProfileSetupScreen } from "../src/screens/ProfileSetupScreen";
import { RegisterScreen } from "../src/screens/RegisterScreen";
import { SuspendedScreen } from "../src/screens/SuspendedScreen";
import { Button, CheckRow, Field, Screen, Tile } from "../src/ui/kit";
import { colours, TOUCH_HEIGHT } from "../src/ui/theme";
import { mountShimmed } from "../test-support/reactShim";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);

interface Node { type: unknown; props: Record<string, unknown> }

function walk(node: unknown): Node[] {
  if (Array.isArray(node)) return node.flatMap(walk);
  if (!React.isValidElement(node)) return [];
  const props = node.props as Record<string, unknown>;
  return [{ type: node.type, props }, ...walk(props.children)];
}

const flat = (style: unknown) => (StyleSheet.flatten(style as never) ?? {}) as Record<string, unknown>;
const buttons = (node: unknown) => walk(node).filter((n) => n.type === Button);
const noop = () => undefined;

it("gives disabled buttons readable colours without fading", () => {
  const c = colours.light;
  const filled = mountShimmed(Button, { label: "Go", onPress: noop, disabled: true });
  const fTree = walk(filled.render());
  const fStyle = flat(fTree[0]!.props.style);
  const fText = flat(fTree.find((n) => n.type === Text)!.props.style);
  expect(fStyle.opacity).toBeUndefined();
  expect(fStyle).toMatchObject({ backgroundColor: c.tint, borderWidth: 1, borderColor: c.fieldEdge });
  expect(fText.color).toBe(c.greyText);

  const plain = mountShimmed(Button, { label: "Back", kind: "secondary", onPress: noop, disabled: true });
  const pTree = walk(plain.render());
  expect(flat(pTree[0]!.props.style)).toMatchObject({ backgroundColor: "transparent" });
  expect(flat(pTree.find((n) => n.type === Text)!.props.style).color).toBe(c.greyText);
});

it("centres text in Field and highlights focus edge without changing width", () => {
  const c = colours.light;
  const onFocus = jest.fn();
  const onBlur = jest.fn();
  const mount = mountShimmed(Field, { label: "Name", value: "", onFocus, onBlur });
  const input = () => walk(mount.render()).find((n) => n.type === TextInput)!;
  const before = flat(input().props.style);
  expect(input().props.textAlignVertical).toBe("center");
  expect(before).toMatchObject({ borderWidth: 1, borderColor: c.fieldEdge });

  (input().props.onFocus as (e: unknown) => void)({ target: 1 });
  expect(onFocus).toHaveBeenCalledTimes(1);
  expect(flat(input().props.style)).toMatchObject({ borderWidth: 2, borderColor: c.action });

  (input().props.onBlur as (e: unknown) => void)({ target: 1 });
  expect(onBlur).toHaveBeenCalledTimes(1);
  expect(flat(input().props.style)).toMatchObject({ borderWidth: 1, borderColor: c.fieldEdge });
});

it("renders real 48-high tappable checkboxes on RegisterScreen", () => {
  const reg = mountShimmed(RegisterScreen, { busy: false, error: null, onSubmit: async () => null });
  const rows = () => walk(reg.render()).filter((n) => n.type === CheckRow);
  expect(rows()).toHaveLength(2);
  expect(rows()[0]!.props.checked).toBe(false);
  (rows()[0]!.props.onChange as (next: boolean) => void)(true);
  expect(rows()[0]!.props.checked).toBe(true);

  const box = (checked: boolean) => mountShimmed(CheckRow, { label: "18+", checked, onChange: noop }).render();
  const off = walk(box(false))[0]!;
  expect(off.props.accessibilityRole).toBe("checkbox");
  expect(off.props.accessibilityState).toEqual({ checked: false, disabled: false });
  expect(flat(off.props.style).minHeight).toBeGreaterThanOrEqual(TOUCH_HEIGHT);
  const on = walk(box(true));
  expect(on[0]!.props.accessibilityState).toEqual({ checked: true, disabled: false });
  expect(on.some((n) => n.type === Text && n.props.children === "✓")).toBe(true);
});

it("sets one main button per screen and keeps irreversible danger red last step only", () => {
  const confirm = mountShimmed(ConfirmScreen, { title: "T", text: "X", keepLabel: "Stay", onKeep: noop, goLabel: "End", onGo: noop });
  expect(buttons(confirm.render()).map((b) => [b.props.label, b.props.kind ?? "primary"])).toEqual([["Stay", "secondary"], ["End", "danger"]]);

  const del = mountShimmed(DeleteScreen, { calls: null, deletion: null, onKeep: noop, onDelete: noop });
  expect(buttons(del.render()).map((b) => b.props.kind ?? "primary")).toEqual(["secondary", "danger"]);

  const catalog = { languages: ["en"], interests: ["music"] };
  const setup = mountShimmed(ProfileSetupScreen, { api: {} as never, catalog, onSaved: noop, onSignOut: noop });
  expect(buttons(setup.render()).map((b) => b.props.kind ?? "primary")).toEqual(["primary", "secondary"]);

  const settings = mountShimmed(SettingsHome, { onSignOut: noop, onDelete: noop });
  expect(walk(settings.render()).some((n) => n.type === Tile)).toBe(true);
  expect(buttons(settings.render()).map((b) => b.props.kind ?? "primary")).toEqual(["secondary", "link"]);

  const susp = mountShimmed(SuspendedScreen, { barred: { status: { status: "suspended", reason: "review", until: null } } as never, onCheck: async () => undefined, onSignOut: noop, onDelete: noop });
  expect(buttons(susp.render()).map((b) => b.props.kind ?? "primary")).toEqual(["primary", "secondary", "link"]);
});

it("keeps the last control of each L2 screen inside ScrollView and outside fixed heights at 2x font scale", () => {
  const spy = jest.spyOn(PixelRatio, "getFontScale").mockReturnValue(2);
  try {
    expect(walk(mountShimmed(Screen, { title: "T", children: null }).render()).some((n) => n.type === ScrollView)).toBe(true);
    const screens: readonly [string, unknown][] = [
      ["Continue", mountShimmed(RegisterScreen, { busy: false, error: null, onSubmit: async () => null }).render()],
      ["Delete my account", mountShimmed(SettingsHome, { onSignOut: noop, onDelete: noop }).render()],
      ["End", mountShimmed(ConfirmScreen, { title: "T", text: "X", keepLabel: "Stay", onKeep: noop, goLabel: "End", onGo: noop }).render()],
      ["Delete for good", mountShimmed(DeleteScreen, { calls: null, deletion: null, onKeep: noop, onDelete: noop }).render()],
      ["Delete my account", mountShimmed(SuspendedScreen, { barred: { status: { status: "suspended", reason: "review", until: null } } as never, onCheck: async () => undefined, onSignOut: noop, onDelete: noop }).render()],
    ];
    for (const [lastLabel, tree] of screens) {
      const nodes = walk(tree);
      expect(nodes.some((n) => n.type === Screen)).toBe(true);
      expect(nodes.filter((n) => n.type === Button).at(-1)?.props.label).toBe(lastLabel);
      expect(nodes.some((n) => n.props.numberOfLines !== undefined)).toBe(false);
      expect(nodes.some((n) => typeof flat(n.props.style).height === "number")).toBe(false);
    }
  } finally {
    spy.mockRestore();
  }
});
