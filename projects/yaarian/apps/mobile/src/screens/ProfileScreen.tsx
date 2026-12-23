import type { AccountId, ProfileCard } from "@yaarian/shared";
import { useState } from "react";
import { Text } from "react-native";

import type { ApiClient } from "../api/client";
import { messageFor } from "../hooks/useLoader";
import { Button, Chip, Notice, Row, Screen } from "../ui/kit";
import { SafetyPanel } from "../ui/ReportPanel";
import type { SafetyOutbox } from "../viewmodel/safetyOutbox";
import { introChoices } from "../viewmodel/discovery";
import { DISCOVERY_LABELS } from "../viewmodel/labels";

export interface ProfileScreenProps {
  api: ApiClient;
  profile: ProfileCard;
  /** The signed-in user's own languages and interests (null when unknown). */
  own: Pick<ProfileCard, "languages" | "interests"> | null;
  onBack: () => void;
  blockPeer?: (accountId: AccountId) => Promise<"ok" | "failed">;
  outbox?: SafetyOutbox | null;
}

export function ProfileScreen({ api, profile, own, onBack, blockPeer, outbox = null }: ProfileScreenProps) {
  const choices = introChoices(own);
  const [choiceKey, setChoiceKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const choice = choices.find((item) => item.key === choiceKey) ?? null;

  const send = async () => {
    if (choice === null) return;
    try {
      await api.sendFriendRequest({ to: profile.accountId, ...choice.selection });
      setNotice("Friend request sent.");
    } catch (failure) {
      setNotice(messageFor(failure));
    }
  };

  return (
    <Screen
      title={profile.handle}
      onBack={() => {
        outbox?.read("profile"); // leaving by one's own hand: what this screen said has been had
        onBack();
      }}
    >
      <Text>{[...profile.languages, ...profile.interests].join(" · ")}</Text>
      <Text style={{ fontWeight: "600" }}>{DISCOVERY_LABELS.chooseIntro}</Text>
      <Row>
        {choices.map((item) => (
          <Chip key={item.key} label={item.label} selected={choiceKey === item.key} onPress={() => setChoiceKey(item.key)} />
        ))}
      </Row>
      <Button label={DISCOVERY_LABELS.sendRequest} disabled={choice === null} onPress={() => void send()} />
      <Notice text={notice} />
      <SafetyPanel
        api={api}
        target={{ accountId: profile.accountId, context: "profile" }}
        onBlocked={onBack}
        name={profile.handle}
        outbox={outbox}
        {...(blockPeer === undefined ? {} : { blockPeer })}
      />
    </Screen>
  );
}
