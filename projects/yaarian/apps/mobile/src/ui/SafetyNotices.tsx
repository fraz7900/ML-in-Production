import { useSyncExternalStore } from "react";
import { ScrollView, Text } from "react-native";

import { reportsOf, unsentText, type BlockPeer, type SafetyOutbox } from "../viewmodel/safetyOutbox";
import { Button, Row } from "./kit";
import { radius, type } from "./theme";
import { themed, useText } from "./useStyles";

/**
 * The box for a block or a report that failed out of sight. It takes its own room below what it follows and covers
 * nothing, at most a third of the height and scrolling inside (F-T-033-590). Only the newest person is shown, with
 * their newest report, and the number of what else is held.
 */
export function SafetyNotices({ outbox, blockPeer, covered = false }: { outbox: SafetyOutbox; blockPeer?: BlockPeer; covered?: boolean }) {
  const styles = useStyles();
  const text = useText();
  const people = useSyncExternalStore(outbox.subscribe, outbox.getSnapshot);
  const reportOnWay = useSyncExternalStore(outbox.subscribe, outbox.getReportOnWay);
  const newest = people[people.length - 1];
  const reports = newest === undefined ? 0 : reportsOf(newest).length;
  const more = people.length - 1 + Math.max(0, reports - 1);
  // Grey only with nothing to send: neither holds up the other (F-T-033-861).
  const noBlock = newest?.sending === true || reports === newest?.requests.length;
  const noReport = reportOnWay || reports === 0;
  return (
    <ScrollView
      style={[styles.room, newest === undefined ? null : styles.box]}
      contentContainerStyle={newest === undefined ? undefined : styles.content}
      keyboardShouldPersistTaps="handled"
      // Under a question or a cover of the whole app: out of reach, and as before when that goes (F-T-048-371).
      accessibilityElementsHidden={covered}
      importantForAccessibility={covered ? "no-hide-descendants" : "auto"}
      pointerEvents={covered ? "none" : "auto"}
    >
      {/* Always there, so that Android reads a new text out once; iOS has no live region and needs its own announcement. */}
      <Text accessibilityLiveRegion="polite" style={styles.text}>
        {newest === undefined ? "" : unsentText(newest)}
      </Text>
      {newest === undefined ? null : (
        <Row>
          <Button label="Try again" disabled={noBlock && noReport} onPress={() => void outbox.retry(newest.accountId, blockPeer)} />
          <Button label="Close" kind="secondary" onPress={() => outbox.dismiss(newest.accountId)} />
        </Row>
      )}
      {more > 0 ? <Text style={text.body}>{`and ${more} more`}</Text> : null}
    </ScrollView>
  );
}

const useStyles = themed((c) => ({
  room: { flexGrow: 0, flexShrink: 1, maxHeight: "33%" },
  // The smallest height keeps the message readable where the screen is full; the box then ends below the lower edge.
  box: { minHeight: 96, borderWidth: 1, borderColor: c.error, borderRadius: radius.tile, margin: 8, backgroundColor: c.tile },
  content: { padding: 12, gap: 8 },
  text: { color: c.error, fontSize: type.body },
}));
