import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import type { WaitActionKey, WaitModel } from "../viewmodel/practiceWait";
import { Button } from "./kit";
import { useSpoken } from "./useSpoken";

export interface PracticeWaitProps {
  model: WaitModel;
  onAction: (key: WaitActionKey) => void;
  /** Something lies over this screen: it says nothing, and speaks when it is seen again. */
  covered: boolean;
}

/** Sending, waiting, "not sent" and the ending, on the whole screen. No countdown and no bar. */
export function PracticeWait({ model, onAction, covered }: PracticeWaitProps) {
  useSpoken(covered ? null : model.text);
  return (
    <SafeAreaView
      style={styles.all}
      accessibilityElementsHidden={covered}
      importantForAccessibility={covered ? "no-hide-descendants" : "auto"}
    >
      <ScrollView contentContainerStyle={styles.middle}>
        <Text accessibilityLiveRegion="polite" style={styles.text}>
          {model.text}
        </Text>
      </ScrollView>
      {/* Outside the scrolling part, one below the other: in sight also at the largest type. */}
      <View style={styles.buttons}>
        {model.actions.map((action, index) => (
          <Button key={action.key} label={action.label} kind={index === 0 ? "primary" : "secondary"} onPress={() => onAction(action.key)} />
        ))}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  all: { flex: 1, backgroundColor: "#fff" },
  middle: { flexGrow: 1, justifyContent: "center", padding: 24 },
  text: { fontSize: 18 },
  buttons: { paddingHorizontal: 24, paddingBottom: 16, gap: 12 },
});
