import { useSyncExternalStore } from "react";
import { ScrollView, StyleSheet, Text } from "react-native";

import { unsentText, type BlockPeer, type SafetyOutbox } from "../viewmodel/safetyOutbox";
import { Button, Row } from "./kit";

/**
 * The box for a block or a report that failed out of sight. It takes its own room below what it follows and covers
 * nothing, at most a third of the height and scrolling inside (F-T-033-590). Only the newest person is shown, with the
 * number of the others.
 */
export function SafetyNotices({ outbox, blockPeer }: { outbox: SafetyOutbox; blockPeer?: BlockPeer }) {
  const people = useSyncExternalStore(outbox.subscribe, outbox.getSnapshot);
  const newest = people[people.length - 1];
  return (
    <ScrollView
      style={[styles.room, newest === undefined ? null : styles.box]}
      contentContainerStyle={newest === undefined ? undefined : styles.content}
      keyboardShouldPersistTaps="handled"
    >
      {/* Always there, so that Android reads a new text out once; iOS has no live region and needs its own announcement. */}
      <Text accessibilityLiveRegion="polite" style={styles.text}>
        {newest === undefined ? "" : unsentText(newest)}
      </Text>
      {newest === undefined ? null : (
        <Row>
          <Button label="Try again" disabled={newest.sending} onPress={() => void outbox.retry(newest.accountId, blockPeer)} />
          <Button label="Close" kind="secondary" onPress={() => outbox.dismiss(newest.accountId)} />
        </Row>
      )}
      {people.length > 1 ? <Text>{`and ${people.length - 1} more`}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  room: { flexGrow: 0, flexShrink: 1, maxHeight: "33%" },
  // The smallest height keeps the message readable where the screen is full; the box then ends below the lower edge.
  box: { minHeight: 96, borderWidth: 1, borderColor: "#b3261e", borderRadius: 10, margin: 8, backgroundColor: "#fff" },
  content: { padding: 12, gap: 8 },
  text: { color: "#b3261e" },
});
