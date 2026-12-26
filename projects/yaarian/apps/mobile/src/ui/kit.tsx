import { useContext, useEffect, useRef, useSyncExternalStore, type ComponentRef, type ReactNode } from "react";
import { AccessibilityInfo, findNodeHandle, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";

import { UPDATE_LINE } from "../viewmodel/updateTexts";
import { UpdateContext } from "./updateContext";

const never = () => () => undefined;

function FocusedTitle({ title }: { title: string }) {
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  useEffect(() => {
    const node = findNodeHandle(titleRef.current);
    if (node !== null && node !== undefined) AccessibilityInfo.setAccessibilityFocus(node);
  }, []);
  return (
    <Text ref={titleRef} accessibilityRole="header" style={styles.title}>
      {title}
    </Text>
  );
}

export function Screen({ title, children, onBack, focusTitle = false }: { title: string; children: ReactNode; onBack?: () => void; focusTitle?: boolean }) {
  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        {onBack === undefined ? null : <Button label="Back" onPress={onBack} kind="link" />}
        {focusTitle ? (
          <FocusedTitle title={title} />
        ) : (
          <Text accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
        )}
      </View>
      {/* The keyboard takes room from the screen instead of lying over what is below a field (T-053 S9). */}
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

export interface ButtonProps {
  label: string;
  onPress: () => void;
  /** A finger has come down: for a guard that judges a tap by when its touch began. */
  onPressIn?: () => void;
  /** The touch has ended, with or without a tap. */
  onPressOut?: () => void;
  disabled?: boolean;
  /** Told to a screen reader only; the caller also disables the button. */
  busy?: boolean;
  kind?: "primary" | "secondary" | "danger" | "link";
}

export function Button({ label, onPress, onPressIn, onPressOut, disabled = false, busy = false, kind = "primary" }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={onPress}
      {...(onPressIn === undefined ? {} : { onPressIn })}
      {...(onPressOut === undefined ? {} : { onPressOut })}
      style={[styles.button, styles[kind], disabled && styles.disabled]}
    >
      <Text style={[styles.buttonText, kind === "link" && styles.linkText]}>{label}</Text>
    </Pressable>
  );
}

/** `capitals`: every letter comes as a capital; without it, nothing is capitalised. */
export function Field(props: TextInputProps & { label: string; capitals?: boolean }) {
  const { label, capitals = false, ...input } = props;
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput {...input} accessibilityLabel={label} style={styles.input} autoCapitalize={capitals ? "characters" : "none"} autoCorrect={false} />
    </View>
  );
}

/** `live`: always there, so that Android reads a new text out; iOS has no live region and needs an announcement. */
export function Notice({ text, tone = "info", live = false, selectable = false }: { text: string | null; tone?: "info" | "error"; live?: boolean; selectable?: boolean }) {
  const updates = useContext(UpdateContext);
  // Outside a Provider there is no notice to follow, and the line is drawn as it is given.
  const refusing = useSyncExternalStore(updates?.subscribe ?? never, () => updates === null || updates.getState() !== "none");
  // What a refused form or message kept is not true any more once the server has stopped refusing (F-T-051-238).
  const shown = text === UPDATE_LINE && !refusing ? null : text;
  if (shown === null && !live) return null;
  return (
    // Empty, it is no stop for a screen reader.
    <Text selectable={selectable} {...(live ? { accessibilityLiveRegion: "polite" as const } : {})} {...(shown === null ? { accessible: false } : {})} style={[styles.notice, tone === "error" && styles.error, shown === null && styles.silent]}>
      {shown ?? ""}
    </Text>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={[styles.chip, selected && styles.chipOn]}>
      <Text>{label}</Text>
    </Pressable>
  );
}

export function Row({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  header: { paddingTop: 56, paddingHorizontal: 16, paddingBottom: 8, flexDirection: "row", alignItems: "center", gap: 12 },
  title: { fontSize: 22, fontWeight: "700" },
  fill: { flex: 1 },
  body: { padding: 16, gap: 12 },
  button: { minHeight: 48, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  primary: { backgroundColor: "#0b6e4f" },
  secondary: { backgroundColor: "#5b6770" },
  danger: { backgroundColor: "#b3261e" },
  link: { backgroundColor: "transparent", paddingHorizontal: 0 },
  disabled: { opacity: 0.4 },
  buttonText: { color: "#fff", fontWeight: "600" },
  linkText: { color: "#0b6e4f" },
  field: { gap: 4 },
  label: { fontWeight: "600" },
  input: { borderWidth: 1, borderColor: "#c8ced3", borderRadius: 8, padding: 10 },
  notice: { color: "#33414a" },
  // Out of the layout, so no line and no gap, but still a view that Android watches (F-T-033-705).
  silent: { position: "absolute", width: 1, height: 1 },
  error: { color: "#b3261e" },
  chip: { borderWidth: 1, borderColor: "#c8ced3", borderRadius: 16, paddingVertical: 6, paddingHorizontal: 12 },
  chipOn: { backgroundColor: "#d7efe6", borderColor: "#0b6e4f" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
});
