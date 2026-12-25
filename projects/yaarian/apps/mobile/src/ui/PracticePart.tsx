/** "Practice call" on a profile, and the line about my own state (T-041 S7 P8). */
import type { ProfileCard } from "@yaarian/shared";
import { useContext, useEffect, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, Switch, Text, View } from "react-native";

import type { PracticeSession } from "../practice/meeting";
import { messageFor } from "../hooks/loaderStore";
import {
  askPart, createAsking, NOTHING_PICKED, ownStateText, sharedLanguages, type PracticeDoor,
} from "../viewmodel/practiceAsk";
import {
  ASK_BUTTON, GENERIC_TEXT, LANGUAGE_GROUP, MICROPHONE_TEXT, PART_HINT, PART_TITLE, PRACTICE_REQUESTS_LABEL, PRACTICE_REQUESTS_TEXT,
  SENTENCE_GROUP,
} from "../viewmodel/practiceTexts";
import { Notice } from "./kit";
import { CoveredContext } from "./Underneath";

const nothing = (): (() => void) => () => undefined;
const unknown = (): null => null;
const still = (): boolean => false;

function useOwnState(own: PracticeDoor["own"] | null) {
  return useSyncExternalStore(own?.subscribe ?? nothing, own?.get ?? unknown);
}

function ChoiceButton({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={[styles.choice, selected && styles.choiceOn]}
    >
      <Text>{label}</Text>
    </Pressable>
  );
}

export interface PracticePartProps {
  door: PracticeDoor;
  /** The open profile: the request goes to this person, with this name. */
  profile: Pick<ProfileCard, "accountId" | "handle" | "languages">;
  own: Pick<ProfileCard, "languages"> | null;
}

/** Give it the profile's account as key: a choice never goes over to another person. */
export function PracticePart({ door, profile, own }: PracticePartProps) {
  const state = useOwnState(door.own);
  const [picked, setPicked] = useState(NOTHING_PICKED);
  /** Why the last tap sent nothing. */
  const [problem, setProblem] = useState<string | null>(null);
  const covered = useContext(CoveredContext);
  const [asking] = useState(() => createAsking(door));
  useEffect(() => asking.start(), [asking]);
  const part = askPart(state, sharedLanguages(own, profile), picked);

  if (part.kind === "none") return null;
  const chosen = part.kind === "ask" ? part.chosen : null;
  const ask = async () => {
    if (chosen === null) return;
    const tapped = await asking.tap({ to: profile.accountId, name: profile.handle, ...chosen });
    if (tapped === "nothing") return;
    // Not sent, the choices stay. Sent: back on this profile after an ending, nothing is chosen for the person.
    const text = tapped === "denied" ? MICROPHONE_TEXT : tapped === "failed" ? GENERIC_TEXT : null;
    setProblem(text);
    if (text === null) setPicked(NOTHING_PICKED);
    else if (!covered()) AccessibilityInfo.announceForAccessibility(text);
  };
  return (
    <View style={styles.part}>
      <Text accessibilityRole="header" style={styles.title}>
        {PART_TITLE}
      </Text>
      {part.kind === "off" ? (
        <Text>{part.text}</Text>
      ) : (
        <>
          <View accessibilityRole="radiogroup" accessibilityLabel={LANGUAGE_GROUP} style={styles.row}>
            {part.languages.map(({ code, label, selected }) => (
              <ChoiceButton key={code} label={label} selected={selected} onPress={() => setPicked((now) => ({ ...now, language: code }))} />
            ))}
          </View>
          {part.sentences.length === 0 ? null : (
            <View accessibilityRole="radiogroup" accessibilityLabel={SENTENCE_GROUP} style={styles.column}>
              {part.sentences.map(({ promptId, label, selected }) => (
                <ChoiceButton key={promptId} label={label} selected={selected} onPress={() => setPicked((now) => ({ ...now, promptId }))} />
              ))}
            </View>
          )}
          <Text>{PART_HINT}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: chosen === null }}
            disabled={chosen === null}
            onPress={() => void ask()}
            style={[styles.ask, chosen === null && styles.disabled]}
          >
            <Text style={styles.askText}>{ASK_BUTTON}</Text>
          </Pressable>
          {problem === null ? null : <Text>{problem}</Text>}
        </>
      )}
    </View>
  );
}

/** My switch "practice requests", there once the server has told its position and practice calls are not off for me. */
export function PracticeRequestsSwitch({ own }: { own: PracticeSession["own"] | null }) {
  const state = useOwnState(own);
  const subscribe = own?.subscribe ?? nothing;
  const on = useSyncExternalStore(subscribe, own?.requestsOn ?? unknown);
  const saving = useSyncExternalStore(subscribe, own?.saving ?? still);
  /** Why the change to `wanted` failed. */
  const [failed, setFailed] = useState<{ text: string; wanted: boolean } | null>(null);
  if (own === null || on === null || (state !== "ready" && state !== "email_not_confirmed")) return null;

  // A later read shows that it was saved after all: the text goes, for good (F-T-041-2658).
  const saved = failed !== null && !saving && on === failed.wanted;
  if (saved) setFailed(null);
  const notice = failed === null || saved ? null : failed.text;

  const change = async (value: boolean): Promise<void> => {
    setFailed(null);
    const failure = await own.setRequests(value);
    if (failure !== null) setFailed({ text: messageFor(failure), wanted: value });
  };
  return (
    <View style={styles.part}>
      <View style={styles.setting}>
        <Switch
          accessibilityLabel={PRACTICE_REQUESTS_LABEL}
          accessibilityHint={PRACTICE_REQUESTS_TEXT}
          disabled={saving}
          value={on}
          onValueChange={(value) => void change(value)}
        />
        <Text style={styles.title}>{PRACTICE_REQUESTS_LABEL}</Text>
      </View>
      <Text>{PRACTICE_REQUESTS_TEXT}</Text>
      <Notice text={notice} tone="error" />
    </View>
  );
}

/** One line in Settings, for someone who only wants to be asked and never opens a profile. */
export function PracticeStateLine({ own }: { own: PracticeDoor["own"] | null }) {
  const text = ownStateText(useOwnState(own));
  return text === null ? null : <Text>{text}</Text>;
}

const styles = StyleSheet.create({
  part: { gap: 8 },
  setting: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48 },
  title: { fontWeight: "600" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  column: { gap: 8 },
  choice: { minHeight: 48, justifyContent: "center", borderWidth: 1, borderColor: "#c8ced3", borderRadius: 16, paddingVertical: 6, paddingHorizontal: 12 },
  choiceOn: { backgroundColor: "#d7efe6", borderColor: "#0b6e4f", borderWidth: 2 },
  ask: { minHeight: 48, justifyContent: "center", alignItems: "center", paddingVertical: 12, paddingHorizontal: 16, borderRadius: 10, backgroundColor: "#0b6e4f" },
  disabled: { opacity: 0.4 },
  askText: { color: "#fff", fontWeight: "600" },
});
