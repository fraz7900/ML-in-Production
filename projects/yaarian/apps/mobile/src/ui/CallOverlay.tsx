import type { ReactNode } from "react";
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import type { CallActionKey, CallOverlayModel } from "../viewmodel/callUi";
import { Button, Notice, Row } from "./kit";

export interface CallOverlayProps {
  model: CallOverlayModel;
  onAction: (key: CallActionKey) => void;
  /** The Report and Block panel (null when the call is over because of a block). */
  safety: ReactNode;
  /** The box for failed blocks and reports, last, so that it pushes neither the call's buttons nor "Send report" away. */
  notices?: ReactNode;
  /** While this says no, the call's buttons take no tap: a screen that has just come under a finger. */
  ready?: (() => boolean) & { pressIn?: () => void; pressOut?: () => void };
  /** Something that goes first lies over it: a screen reader finds nothing of it (F-T-052-135). */
  unreachable?: boolean;
}

/** The full-screen call surface. Display only: every press is an intent the controller checks against the shown gen. */
export function CallOverlay({ model, onAction, safety, notices = null, ready = () => true, unreachable = false }: CallOverlayProps) {
  const press = (key: CallActionKey) => {
    if (ready()) onAction(key);
  };
  const actions = (
    <Row>
      {model.actions.map((action) => (
        <Button
          key={action.key}
          label={action.label}
          kind={action.kind}
          onPress={() => press(action.key)}
          onPressIn={() => ready.pressIn?.()}
          onPressOut={() => ready.pressOut?.()}
        />
      ))}
    </Row>
  );
  // One layout for every call: everything above the buttons scrolls, so that they stay in sight at the largest type
  // (T-041 S7 P11) and above the keyboard, and the report form has the room that is left (F-T-053-45).
  return (
    // The buttons lie at the lower edge: clear of the system's bar there (F-T-041-2592). The room around the screen is
    // on this view, because the one that makes way for the keyboard sets its own lower padding (F-T-053-42).
    <SafeAreaView
      edges={["bottom"]}
      accessibilityViewIsModal={!unreachable}
      accessibilityElementsHidden={unreachable}
      importantForAccessibility={unreachable ? "no-hide-descendants" : "auto"}
      style={styles.overlay}
    >
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView contentContainerStyle={styles.scrolled} keyboardShouldPersistTaps="handled">
          <Text accessibilityRole="header" style={styles.title}>
            {model.title}
          </Text>
          {/* Android reads a change of the text out by this; on iOS `CallLayer` announces it (`useSpoken`). */}
          <Text accessibilityLiveRegion="polite" style={styles.status}>
            {model.status}
          </Text>
          {model.time === undefined ? null : <Notice text={model.time} live />}
          <Notice text={model.note} />
          {safety}
          {notices}
        </ScrollView>
        {actions}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: "#fff", padding: 24, paddingTop: 72, gap: 16 },
  title: { fontSize: 24, fontWeight: "700" },
  status: { fontSize: 16 },
  scrolled: { gap: 16 },
  fill: { flex: 1, gap: 16 },
});
