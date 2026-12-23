/** React Native's few components as plain DOM elements; AppState counts its listeners. */
import * as React from "react";

type P = Record<string, unknown> & { children?: React.ReactNode };
const box = (tag: string) => ({ children }: P) => React.createElement(tag, null, children);

export const View = box("div");
export const ScrollView = box("div");
export const Text = box("span");
export const ActivityIndicator = () => React.createElement("i", { "data-kind": "spinner" });
export const Pressable = ({ children, onPress, disabled }: P) =>
  React.createElement("button", { onClick: () => (onPress as () => void)(), disabled: disabled === true }, children);
export const Switch = ({ value, onValueChange, disabled, accessibilityLabel }: P) =>
  React.createElement("button", {
    "data-switch": String(accessibilityLabel),
    disabled: disabled === true,
    onClick: () => (onValueChange as (v: boolean) => void)(value !== true),
  });
export const TextInput = ({ value, onChangeText, accessibilityLabel }: P) =>
  React.createElement("input", {
    "data-field": String(accessibilityLabel),
    value: String(value ?? ""),
    onChange: (e: { target: { value: string } }) => (onChangeText as (v: string) => void)(e.target.value),
  });
export const StyleSheet = { create: <T,>(styles: T): T => styles };

export const appStateListeners = new Set<(state: string) => void>();
export const AppState = {
  addEventListener: (_type: string, handler: (state: string) => void) => {
    appStateListeners.add(handler);
    return { remove: () => void appStateListeners.delete(handler) };
  },
};
