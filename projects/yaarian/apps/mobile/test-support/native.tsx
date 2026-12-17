import { createElement, type ReactNode } from "react";

/** DOM substitutes for the few react-native primitives the app uses, so screens can be rendered by react-dom. */
interface PressableProps {
  onPress?: () => void;
  disabled?: boolean;
  children?: ReactNode;
}

export const native = {
  Switch: ({ value, disabled, onValueChange, accessibilityLabel }: { value?: boolean; disabled?: boolean; onValueChange?: (v: boolean) => void; accessibilityLabel?: string }) =>
    createElement("input", {
      type: "checkbox",
      checked: value ?? false,
      disabled,
      "aria-label": accessibilityLabel,
      onChange: (event: { target: { checked: boolean } }) => onValueChange?.(event.target.checked),
    }),
  Text: ({ children }: { children?: ReactNode }) => createElement("span", null, children),
  View: ({ children }: { children?: ReactNode }) => createElement("div", null, children),
  ScrollView: ({ children }: { children?: ReactNode }) => createElement("div", null, children),
  TextInput: ({ value, onChangeText, accessibilityLabel }: { value?: string; onChangeText?: (t: string) => void; accessibilityLabel?: string }) =>
    createElement("input", { value, "aria-label": accessibilityLabel, onChange: (event: { target: { value: string } }) => onChangeText?.(event.target.value) }),
  ActivityIndicator: () => createElement("span", null, "…"),
  StyleSheet: { create: <T,>(styles: T): T => styles },
  Platform: { OS: "android" },
  AppState: { addEventListener: () => ({ remove() {} }) },
  Pressable: ({ onPress, disabled, children }: PressableProps) =>
    createElement("button", { onClick: onPress, disabled }, children),
};
