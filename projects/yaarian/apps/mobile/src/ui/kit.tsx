import { useContext, useEffect, useRef, useState, useSyncExternalStore, type ComponentRef, type ReactNode } from "react";
import { AccessibilityInfo, findNodeHandle, KeyboardAvoidingView, Platform, Pressable, ScrollView, StatusBar, Text, TextInput, useColorScheme, View, type TextInputProps } from "react-native";

import { UPDATE_LINE } from "../viewmodel/updateTexts";
import { radius, space, TOUCH_HEIGHT, type } from "./theme";
import { UpdateContext } from "./updateContext";
import { themed, useColours, useText } from "./useStyles";
import type { TapGuard } from "./tapGuard";

const never = () => () => undefined;

/** The status bar's letters fit the ground. iOS does that by itself; asked for there, React Native reports an error. */
function StatusLetters() {
  const scheme = useColorScheme();
  return Platform.OS === "android" ? <StatusBar barStyle={scheme === "dark" ? "light-content" : "dark-content"} /> : null;
}

function FocusedTitle({ title }: { title: string }) {
  const styles = useStyles();
  const text = useText();
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  useEffect(() => {
    const node = findNodeHandle(titleRef.current);
    if (node !== null && node !== undefined) AccessibilityInfo.setAccessibilityFocus(node);
  }, []);
  return (
    <Text ref={titleRef} accessibilityRole="header" style={[text.title, styles.title]}>
      {title}
    </Text>
  );
}

export function Screen({ title, children, onBack, backGuard, focusTitle = false }: { title: string; children: ReactNode; onBack?: () => void; backGuard?: TapGuard; focusTitle?: boolean }) {
  const styles = useStyles();
  const text = useText();
  return (
    <View style={styles.screen}>
      <StatusLetters />
      <View style={styles.header}>
        {onBack === undefined ? null : (
          <Button
            label="Back"
            onPress={onBack}
            kind="link"
            {...(backGuard === undefined ? {} : {
              onPressIn: backGuard.pressIn,
              onPressOut: backGuard.pressOut,
              onTouchStart: backGuard.touchStart,
              onTouchEnd: backGuard.touchEnd,
              onTouchCancel: backGuard.touchCancel,
            })}
          />
        )}
        {focusTitle ? (
          <FocusedTitle title={title} />
        ) : (
          <Text accessibilityRole="header" style={[text.title, styles.title]}>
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
  /** Raw touch lifecycle passed through Pressable without being overwritten by usePressability. */
  onTouchStart?: () => void;
  onTouchEnd?: (event?: { nativeEvent?: { touches?: readonly unknown[] } }) => void;
  onTouchCancel?: () => void;
  disabled?: boolean;
  /** Told to a screen reader only; the caller also disables the button. */
  busy?: boolean;
  /** Whether a toggle button's section is currently open (screen reader). */
  expanded?: boolean;
  kind?: "primary" | "secondary" | "danger" | "link";
}

export function Button({ label, onPress, onPressIn, onPressOut, onTouchStart, onTouchEnd, onTouchCancel, disabled = false, busy = false, expanded, kind = "primary" }: ButtonProps) {
  const styles = useStyles();
  const plain = kind === "link" || kind === "secondary";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, busy, ...(expanded === undefined ? {} : { expanded }) }}
      disabled={disabled}
      onPress={onPress}
      {...(onPressIn === undefined ? {} : { onPressIn })}
      {...(onPressOut === undefined ? {} : { onPressOut })}
      {...(onTouchStart === undefined ? {} : { onTouchStart })}
      {...(onTouchEnd === undefined ? {} : { onTouchEnd })}
      {...(onTouchCancel === undefined ? {} : { onTouchCancel })}
      style={[styles.button, styles[kind], disabled && (plain ? styles.disabledPlain : styles.disabledFilled)]}
    >
      <Text style={[styles.buttonText, plain && styles.plainText, kind === "danger" && styles.dangerText, disabled && styles.disabledText]}>{label}</Text>
    </Pressable>
  );
}

/** `capitals`: every letter comes as a capital; without it, nothing is capitalised. */
export function Field(props: TextInputProps & { label: string; capitals?: boolean }) {
  const { label, capitals = false, onFocus, onBlur, style, ...input } = props;
  const [focused, setFocused] = useState(false);
  const styles = useStyles();
  const text = useText();
  const colour = useColours();
  return (
    <View style={styles.field}>
      <Text style={text.strong}>{label}</Text>
      <TextInput
        {...input}
        accessibilityLabel={label}
        textAlignVertical={input.multiline ? "top" : "center"}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        style={[styles.input, focused && styles.inputFocused, style]}
        placeholderTextColor={colour.greyText}
        autoCapitalize={capitals ? "characters" : "none"}
        autoCorrect={false}
      />
    </View>
  );
}

/** A tappable row with a real checkbox and tick; at least 48 high. */
export function CheckRow({ label, checked, disabled = false, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (next: boolean) => void }) {
  const styles = useStyles();
  const text = useText();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      style={styles.checkRow}
    >
      <View style={[styles.checkBox, checked && styles.checkBoxOn]}>{checked ? <Text style={styles.checkTick}>✓</Text> : null}</View>
      <Text style={[text.body, styles.checkLabel]}>{label}</Text>
    </Pressable>
  );
}

/** `live`: always there, so that Android reads a new text out; iOS has no live region and needs an announcement. */
export function Notice({ text, tone = "info", live = false, selectable = false, separateLines = false }: { text: string | null; tone?: "info" | "error"; live?: boolean; selectable?: boolean; separateLines?: boolean }) {
  const styles = useStyles();
  const updates = useContext(UpdateContext);
  // Outside a Provider there is no notice to follow, and the line is drawn as it is given.
  const refusing = useSyncExternalStore(updates?.subscribe ?? never, () => updates === null || updates.getState() !== "none");
  // What a refused form or message kept is not true any more once the server has stopped refusing (F-T-051-238).
  const shown = text === UPDATE_LINE && !refusing ? null : text;
  if (shown === null && !live) return null;
  const line = (words: string | null, key?: number) => (
    // Empty, it is no stop for a screen reader.
    <Text key={key} selectable={selectable} {...(live ? { accessibilityLiveRegion: "polite" as const } : {})} {...(words === null ? { accessible: false } : {})} style={[styles.notice, tone === "error" && styles.error, words === null && styles.silent]}>
      {words ?? ""}
    </Text>
  );
  // The three lines of the deletion farewell are live before they are filled.
  return separateLines ? <>{(shown?.split("\n") ?? [null, null, null]).map(line)}</> : line(shown);
}

export function Chip({ label, selected, onPress, disabled = false }: { label: string; selected: boolean; onPress: () => void; disabled?: boolean }) {
  const styles = useStyles();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress} style={[styles.chip, selected && styles.chipOn, disabled && styles.disabledFilled, selected && disabled && styles.chipOnDisabled]}>
      <Text style={[styles.chipText, selected && styles.chipTextOn, disabled && styles.disabledText]}>{label}</Text>
    </Pressable>
  );
}

export function Row({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <View style={styles.row}>{children}</View>;
}

export function Tile({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <View style={styles.tile}>{children}</View>;
}

/** A person as the first letter of the name. It says nothing to a screen reader: the name stands beside it. */
export function PersonCircle({ name }: { name: string }) {
  const styles = useStyles();
  return (
    <View style={styles.circle} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {/* A picture, not words: it stays inside its circle whatever the size of the type. */}
      <Text allowFontScaling={false} style={styles.initial}>
        {Array.from(name)[0]?.toUpperCase() ?? ""}
      </Text>
    </View>
  );
}

const CIRCLE = 56;
const CHECK_BOX = 24;

const useStyles = themed((c) => ({
  screen: { flex: 1, backgroundColor: c.page },
  header: { paddingTop: 56, paddingHorizontal: space.large, paddingBottom: space.small, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.medium },
  // Takes another line instead of running off the side at large type.
  title: { flexShrink: 1 },
  fill: { flex: 1 },
  body: { padding: space.large, paddingTop: space.small, gap: space.large },
  button: { minHeight: TOUCH_HEIGHT, paddingVertical: space.small, paddingHorizontal: space.large, borderRadius: radius.round, alignItems: "center", justifyContent: "center" },
  primary: { backgroundColor: c.action },
  secondary: { backgroundColor: "transparent", borderWidth: 1, borderColor: "transparent" },
  danger: { backgroundColor: c.danger },
  link: { backgroundColor: "transparent", paddingHorizontal: 0, borderWidth: 1, borderColor: "transparent" },
  disabledFilled: { backgroundColor: c.tint, borderWidth: 1, borderColor: c.fieldEdge },
  disabledPlain: { backgroundColor: "transparent", borderWidth: 1, borderStyle: "dashed", borderColor: c.fieldEdge },
  buttonText: { color: c.onAction, fontSize: type.body, fontWeight: "600" },
  plainText: { color: c.action },
  dangerText: { color: c.onDanger },
  disabledText: { color: c.greyText },
  field: { gap: space.small },
  input: { minHeight: TOUCH_HEIGHT, borderWidth: 1, borderColor: c.fieldEdge, borderRadius: space.medium, paddingVertical: space.small, paddingHorizontal: space.medium, backgroundColor: c.field, color: c.text, fontSize: type.body },
  // Thicker edge when focused (a second sign beside colour); padding shrinks by 1 px so nothing jumps.
  inputFocused: { borderColor: c.action, borderWidth: 2, paddingVertical: space.small - 1, paddingHorizontal: space.medium - 1 },
  checkRow: { minHeight: TOUCH_HEIGHT, flexDirection: "row", alignItems: "center", gap: space.medium },
  checkBox: { minWidth: CHECK_BOX, minHeight: CHECK_BOX, borderWidth: 1, borderColor: c.fieldEdge, borderRadius: space.small, backgroundColor: c.field, alignItems: "center", justifyContent: "center", paddingHorizontal: 2 },
  checkBoxOn: { backgroundColor: c.action, borderColor: c.action },
  checkTick: { color: c.onAction, fontSize: type.small, fontWeight: "700" },
  checkLabel: { flex: 1 },
  notice: { color: c.greyText, fontSize: type.body },
  // Out of the layout, so no line and no gap, but still a view that Android watches (F-T-033-705).
  silent: { position: "absolute", width: 1, height: 1 },
  error: { color: c.error },
  // The chosen one has an edge as well: colour is not its only sign. The other keeps the room, so nothing moves.
  chip: { minHeight: TOUCH_HEIGHT, maxWidth: "100%", justifyContent: "center", borderWidth: 2, borderColor: "transparent", borderRadius: radius.tile, paddingVertical: space.small, paddingHorizontal: space.medium, backgroundColor: c.tint },
  chipOn: { backgroundColor: c.chosen, borderColor: c.text },
  chipOnDisabled: { borderColor: c.greyText },
  chipText: { color: c.text, fontSize: type.body, flexShrink: 1 },
  chipTextOn: { color: c.onChosen, fontWeight: "600" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: space.small, alignItems: "center" },
  tile: { backgroundColor: c.tile, borderRadius: radius.tile, padding: space.medium, gap: space.medium },
  circle: { width: CIRCLE, height: CIRCLE, borderRadius: radius.round, backgroundColor: c.tint, alignItems: "center", justifyContent: "center" },
  initial: { color: c.text, fontSize: type.heading, fontWeight: "700" },
}));
