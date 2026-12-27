/**
 * "Report or block" of a request's card (T-041 S7 P10b): the profile's panel, on the whole screen in the card's place,
 * so that no answer can be tapped and no other card comes while it is open. It stays when the request ends.
 */
import type { AccountId } from "@yaarian/shared";
import { useRef } from "react";
import { KeyboardAvoidingView, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import type { ApiClient } from "../api/client";
import { CARD_GUARD_MS } from "../viewmodel/practiceCard";
import { CLOSE, SOMEONE } from "../viewmodel/practiceTexts";
import { cardPlace, type BlockPeer, type SafetyOutbox } from "../viewmodel/safetyOutbox";
import { Button } from "./kit";
import { SafetyPanel } from "./ReportPanel";
import { elapsed, useTapGuard } from "./tapGuard";
import { CoveredContext } from "./Underneath";
import { themed, useText } from "./useStyles";

/** Whom the panel is about, kept from the tap: the request may be gone before the panel is. */
export interface Reported {
  requestId: string;
  accountId: AccountId;
  name: string | null;
}

export interface PracticeReporting {
  api: ApiClient;
  outbox: SafetyOutbox;
  blockPeer: BlockPeer;
  open: Reported | null;
  set: (next: Reported | null) => void;
}

export interface PracticeReportProps {
  reporting: PracticeReporting;
  reported: Reported;
  /** Whether a call's screen lies over the panel, asked at the moment something would be said aloud. */
  covered: () => boolean;
}

export function PracticeReport({ reporting: { api, outbox, blockPeer, set }, reported: { requestId, accountId, name }, covered }: PracticeReportProps) {
  const styles = useStyles();
  const text = useText();
  const close = () => set(null);
  /** "Close" gives up what was typed or shown here; a panel that goes by itself does not. */
  const giveUp = () => {
    outbox.giveUpDraft(accountId, cardPlace(requestId));
    close();
  };
  // The panel comes where "Report or block" was: the second tap of a double tap blocks nobody (F-T-041-2599).
  // A touch that began inside the second does not count after it (F-T-052-303).
  const blockReady = useTapGuard(elapsed, useRef(elapsed()), CARD_GUARD_MS);
  return (
    <CoveredContext.Provider value={covered}>
      <SafeAreaView style={styles.all}>
        {/* The keyboard takes room from the screen instead of lying over "Send report". */}
        <KeyboardAvoidingView behavior="padding" style={styles.fill}>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <Text accessibilityRole="header" style={text.heading}>
              {name ?? SOMEONE}
            </Text>
            <SafetyPanel
              api={api}
              target={{ accountId, context: "profile" }}
              blockPeer={blockPeer}
              name={name}
              outbox={outbox}
              place={cardPlace(requestId)}
              onBlocked={close}
              blockReady={blockReady}
            />
          </ScrollView>
          <View style={styles.buttons}>
            <Button label={CLOSE} kind="secondary" onPress={giveUp} />
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </CoveredContext.Provider>
  );
}

const useStyles = themed((c) => ({
  all: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.page },
  fill: { flex: 1 },
  body: { padding: 16, gap: 12 },
  buttons: { paddingHorizontal: 16, paddingBottom: 12 },
}));
