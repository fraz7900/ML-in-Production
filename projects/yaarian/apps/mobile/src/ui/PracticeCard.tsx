/**
 * The card of the person who is asked, its texts and "Connecting" (T-041 S7 P9a). The card lies over the top of the app,
 * takes at most 60 % of its height and leaves the rest usable; its place in the layer comes with P9b.
 */
import type { TalkRequest } from "@yaarian/shared";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import type { AnswerDoor } from "../practice/meeting";
import { defaultSchedule } from "../sync/resource";
import { createPracticeCard } from "../viewmodel/practiceCard";
import { CANCEL, CLOSE, NOT_NOW_BUTTON, REPORT_OR_BLOCK, YES_BUTTON } from "../viewmodel/practiceTexts";
import { radius, TOUCH_HEIGHT, type } from "./theme";
import { useShownSentence } from "./useShownSentence";
import { themed, useText } from "./useStyles";

export interface PracticeCardProps {
  door: AnswerDoor;
  /** "Report or block": the panel is P10's. */
  onReport: (request: TalkRequest) => void;
  setTimer?: (run: () => void, delayMs: number) => () => void;
  /**
   * Says a text to a screen reader without moving the focus; the layer gives `usePracticeSpoken`. It says `text` each time
   * `number` changes and `text` is not null, also when the words are the ones of the time before.
   */
  useSpoken?: (text: string | null, number: number) => void;
}

const silent = (): void => undefined;

/** `guarded`: told when a touch begins and ends, for the buttons that wait out the card's first second. */
function CardButton({
  label,
  onPress,
  quiet = false,
  guarded,
}: {
  label: string;
  onPress: () => void;
  quiet?: boolean;
  guarded?: { touch: () => void; lift: () => void; touchStart: () => void; touchEnd: () => void; touchCancel: () => void };
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      {...(guarded === undefined
        ? {}
        : {
            onPressIn: guarded.touch,
            onPressOut: guarded.lift,
            onTouchStart: guarded.touchStart,
            onTouchEnd: guarded.touchEnd,
            onTouchCancel: guarded.touchCancel,
          })}
      style={[styles.button, quiet ? styles.quiet : styles.loud]}
    >
      <Text style={quiet ? styles.quietText : styles.loudText}>{label}</Text>
    </Pressable>
  );
}

/** A new session brings a new door: give the component that session's key. */
export function PracticeCard({ door, onReport, setTimer = defaultSchedule, useSpoken = silent }: PracticeCardProps) {
  const styles = useStyles();
  const text = useText();
  const [model] = useState(() => createPracticeCard(door, setTimer));
  useEffect(() => model.start(), [model]);
  const view = useSyncExternalStore(model.subscribe, model.get);
  useSpoken(view.spoken, view.spokenNumber);
  const refusedOn = view.kind === "card" && view.noMicrophone !== null ? view.requestId : null;
  const { scroll, onPartLayout, onSentenceLayout } = useShownSentence(refusedOn);

  if (view.kind === "none") return null;
  if (view.kind === "connecting") {
    return (
      <SafeAreaView style={styles.full}>
        <ScrollView contentContainerStyle={styles.middle}>
          <Text accessibilityRole="header" style={text.heading}>
            {view.title}
          </Text>
        </ScrollView>
        <CardButton label={CANCEL} onPress={model.cancel} quiet />
      </SafeAreaView>
    );
  }
  const { requestId } = view;
  return (
    // A card and a text of their own for each request: a finger that is down never answers the next one (F-T-041-2481).
    <SafeAreaView key={`${view.kind}:${requestId}`} edges={["top"]} style={styles.card}>
      <ScrollView ref={scroll} onLayout={onPartLayout} style={styles.scroll} contentContainerStyle={styles.body}>
        {view.kind === "text" ? (
          <Text style={text.heading}>{view.text}</Text>
        ) : (
          <>
            <Text accessibilityRole="header" style={text.heading}>
              {view.title}
            </Text>
            <Text style={text.body}>{view.sentence}</Text>
            {view.inCall === null ? null : <Text style={text.body}>{view.inCall}</Text>}
            {/* In the part that scrolls: at the largest type the title stays (F-T-041-2562). */}
            {view.noMicrophone === null ? null : <Text onLayout={onSentenceLayout} style={text.body}>{view.noMicrophone}</Text>}
            <CardButton
              label={REPORT_OR_BLOCK}
              quiet
              guarded={model}
              onPress={() => {
                const request = model.reported(requestId);
                if (request !== null) onReport(request);
              }}
            />
          </>
        )}
      </ScrollView>
      {view.kind === "text" ? (
        <View style={styles.buttons}>
          <CardButton label={CLOSE} onPress={() => model.close(requestId)} />
        </View>
      ) : (
        // One below the other, so that the largest type has room; outside the scrolling part, so that both stay in sight.
        <View style={styles.buttons}>
          <CardButton label={YES_BUTTON} onPress={() => model.yes(requestId)} guarded={model} />
          <CardButton label={NOT_NOW_BUTTON} onPress={() => model.notNow(requestId)} quiet guarded={model} />
          {/* Below the answers, and its line is kept also when empty: nothing moves them (F-T-041-2479). */}
          <Text numberOfLines={1} accessible={view.more !== null} style={text.body}>
            {view.more ?? " "}
          </Text>
        </View>
      )}
    </SafeAreaView>
  );
}

const useStyles = themed((c) => ({
  card: {
    position: "absolute", top: 0, left: 0, right: 0, maxHeight: "60%", backgroundColor: c.tile, borderBottomWidth: 1,
    borderColor: c.divider,
  },
  full: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.page },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { padding: 16, gap: 8 },
  middle: { flexGrow: 1, justifyContent: "center", padding: 16 },
  buttons: { paddingHorizontal: 16, paddingBottom: 12, gap: 8 },
  button: { minHeight: TOUCH_HEIGHT, paddingVertical: 12, paddingHorizontal: 16, borderRadius: radius.round, alignItems: "center", justifyContent: "center" },
  loud: { backgroundColor: c.action },
  quiet: { backgroundColor: "transparent" },
  loudText: { color: c.onAction, fontSize: type.body, fontWeight: "600" },
  quietText: { color: c.action, fontSize: type.body, fontWeight: "600" },
}));
