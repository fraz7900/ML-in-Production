import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";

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
  return (
    <View accessibilityViewIsModal style={styles.overlay}>
      <Text accessibilityRole="header" style={styles.title}>
        {model.title}
      </Text>
      {/* Reads a change of the text out on Android only; iOS has no live region and needs its own announcement. */}
      <Text accessibilityLiveRegion="polite" style={styles.status}>
        {model.status}
      </Text>
      <Notice text={model.note} />
      <Row>
        {model.actions.map((action) => (
          <Button key={action.key} label={action.label} kind={action.kind} onPress={() => onAction(action.key)} />
        ))}
      </Row>
      {safety}
      {notices}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: "#fff", padding: 24, paddingTop: 72, gap: 16 },
  title: { fontSize: 24, fontWeight: "700" },
  status: { fontSize: 16 },
});
