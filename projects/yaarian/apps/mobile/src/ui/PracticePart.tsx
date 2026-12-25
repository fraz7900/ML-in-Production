/** "Practice call" on a profile, and the line about my own state (T-041 S7 P8). */
import type { ProfileCard } from "@yaarian/shared";
import { useContext, useEffect, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from "react-native";

import {
  askPart, createAsking, NOTHING_PICKED, ownStateText, sharedLanguages, type PracticeDoor,
} from "../viewmodel/practiceAsk";
import {
  ASK_BUTTON, GENERIC_TEXT, LANGUAGE_GROUP, MICROPHONE_TEXT, PART_HINT, PART_TITLE, SENTENCE_GROUP,
} from "../viewmodel/practiceTexts";
import { CoveredContext } from "./Underneath";

const nothing = (): (() => void) => () => undefined;
const unknown = (): null => null;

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

/** One line in Settings, for someone who only wants to be asked and never opens a profile. No switch. */
export function PracticeStateLine({ own }: { own: PracticeDoor["own"] | null }) {
  const text = ownStateText(useOwnState(own));
  return text === null ? null : <Text>{text}</Text>;
}

const styles = StyleSheet.create({
  part: { gap: 8 },
  title: { fontWeight: "600" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  column: { gap: 8 },
  choice: { minHeight: 48, justifyContent: "center", borderWidth: 1, borderColor: "#c8ced3", borderRadius: 16, paddingVertical: 6, paddingHorizontal: 12 },
  choiceOn: { backgroundColor: "#d7efe6", borderColor: "#0b6e4f", borderWidth: 2 },
  ask: { minHeight: 48, justifyContent: "center", alignItems: "center", paddingVertical: 12, paddingHorizontal: 16, borderRadius: 10, backgroundColor: "#0b6e4f" },
  disabled: { opacity: 0.4 },
  askText: { color: "#fff", fontWeight: "600" },
});
