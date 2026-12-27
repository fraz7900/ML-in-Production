/** "What happened?" of the report form (T-053 S9). What is typed goes nowhere but into the report: no log, no storage. */
import { REPORT_TEXT_MAX_LENGTH } from "@yaarian/shared";
import { useContext } from "react";
import { AccessibilityInfo, Text, TextInput, View } from "react-native";

import { space, type } from "./theme";
import { CoveredContext } from "./Underneath";
import { themed, useText } from "./useStyles";

export const REPORT_WORDS_LABEL = "What happened? (optional)";
export const REPORT_WORDS_HINT = "Please do not write names, addresses or phone numbers.";
export const REPORT_WORDS_FULL_TEXT = "No more characters.";
/** The count shows only when this little is left. */
export const REPORT_COUNT_FROM = 100;

export const leftText = (left: number): string => `${left} ${left === 1 ? "character" : "characters"} left`;

export function ReportWords({ value, onChange }: { value: string; onChange: (words: string) => void }) {
  const styles = useStyles();
  const text = useText();
  const left = REPORT_TEXT_MAX_LENGTH - value.length;
  const covered = useContext(CoveredContext);
  const change = (words: string): void => {
    // Said once, when the field fills up; the count itself is never read out as it changes.
    if (left > 0 && words.length >= REPORT_TEXT_MAX_LENGTH && !covered()) AccessibilityInfo.announceForAccessibility(REPORT_WORDS_FULL_TEXT);
    onChange(words);
  };
  return (
    <View style={styles.field}>
      <Text style={text.strong}>{REPORT_WORDS_LABEL}</Text>
      <TextInput
        accessibilityLabel={REPORT_WORDS_LABEL}
        value={value}
        onChangeText={change}
        maxLength={REPORT_TEXT_MAX_LENGTH}
        multiline
        autoCapitalize="sentences"
        autoComplete="off"
        importantForAutofill="no"
        style={styles.input}
      />
      {left > REPORT_COUNT_FROM ? null : <Text style={text.small}>{leftText(Math.max(left, 0))}</Text>}
      <Text style={text.small}>{REPORT_WORDS_HINT}</Text>
    </View>
  );
}

const useStyles = themed((c) => ({
  field: { gap: 8 },
  input: { borderWidth: 1, borderColor: c.fieldEdge, borderRadius: space.medium, padding: 12, minHeight: 96, maxHeight: 200, textAlignVertical: "top", backgroundColor: c.field, color: c.text, fontSize: type.body },
}));
