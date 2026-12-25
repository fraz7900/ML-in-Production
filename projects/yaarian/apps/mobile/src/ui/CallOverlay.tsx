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
}

/** The full-screen call surface. Display only: every press is an intent the controller checks against the shown gen. */
export function CallOverlay({ model, onAction, safety, notices = null }: CallOverlayProps) {
  const actions = (
    <Row>
      {model.actions.map((action) => (
        <Button key={action.key} label={action.label} kind={action.kind} onPress={() => onAction(action.key)} />
      ))}
    </Row>
  );
  // A practice call's screen scrolls, and its button stays in sight at the largest type (T-041 S7 P11).
  if (model.time !== undefined) {
    return (
      // The button lies at the lower edge: clear of the system's bar there (F-T-041-2592).
      <SafeAreaView edges={["bottom"]} accessibilityViewIsModal style={styles.overlay}>
        <KeyboardAvoidingView behavior="padding" style={styles.fill}>
          <ScrollView contentContainerStyle={styles.scrolled} keyboardShouldPersistTaps="handled">
            <Text accessibilityRole="header" style={styles.title}>
              {model.title}
            </Text>
            <Text accessibilityLiveRegion="polite" style={styles.status}>
              {model.status}
            </Text>
            <Notice text={model.time} live />
            <Notice text={model.note} />
            {safety}
            {notices}
          </ScrollView>
          {actions}
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }
  return (
    // The keyboard takes room from the screen; `safety` brings its own scrolling (T-053 S9).
    <KeyboardAvoidingView behavior="padding" accessibilityViewIsModal style={styles.overlay}>
      <Text accessibilityRole="header" style={styles.title}>
        {model.title}
      </Text>
      {/* Android reads a change of the text out by this; on iOS `CallLayer` announces it (`useSpoken`). */}
      <Text accessibilityLiveRegion="polite" style={styles.status}>
        {model.status}
      </Text>
      <Notice text={model.note} />
      {actions}
      {safety}
      {notices}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: "#fff", padding: 24, paddingTop: 72, gap: 16 },
  title: { fontSize: 24, fontWeight: "700" },
  status: { fontSize: 16 },
  scrolled: { gap: 16 },
  fill: { flex: 1, gap: 16 },
});
