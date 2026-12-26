import type { ProfileCard } from "@yaarian/shared";
import { useState } from "react";
import { Text } from "react-native";

import type { ApiClient } from "../api/client";
import type { Catalog } from "../catalog";
import { messageFor } from "../hooks/useLoader";
import { Button, Chip, Notice, Row, Screen } from "../ui/kit";
import { useText } from "../ui/useStyles";
import {
  EMPTY_PROFILE_DRAFT,
  PROFILE_SETUP_HINT,
  buildProfileUpdate,
  toggleDraftInterest,
  toggleDraftLanguage,
  type ProfileDraft,
} from "../viewmodel/profileSetup";

/** Shown after registration and whenever the profile is missing: choose from the server catalog only. */
export function ProfileSetupScreen({
  api,
  catalog,
  onSaved,
  onSignOut,
}: {
  api: ApiClient;
  catalog: Catalog;
  onSaved: (profile: ProfileCard) => void;
  /** Always reachable, so a user who cannot finish setup is never trapped. */
  onSignOut: () => void;
}) {
  const look = useText();
  const [draft, setDraft] = useState<ProfileDraft>(EMPTY_PROFILE_DRAFT);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const update = buildProfileUpdate(draft, catalog);

  const save = async () => {
    if (update === null) return;
    setBusy(true);
    try {
      onSaved(await api.saveMyProfile(update));
    } catch (failure) {
      setError(messageFor(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title="Set up your profile">
      <Notice text={PROFILE_SETUP_HINT} />
      <Text style={look.strong}>Languages (pick at least one)</Text>
      <Row>
        {catalog.languages.map((code) => (
          <Chip key={code} label={code} selected={draft.languages.includes(code)} onPress={() => setDraft(toggleDraftLanguage(draft, code, catalog))} />
        ))}
      </Row>
      <Text style={look.strong}>Interests</Text>
      <Row>
        {catalog.interests.map((slug) => (
          <Chip key={slug} label={slug} selected={draft.interests.includes(slug)} onPress={() => setDraft(toggleDraftInterest(draft, slug, catalog))} />
        ))}
      </Row>
      <Notice text={error} tone="error" />
      <Button label="Save profile" disabled={update === null || busy} onPress={() => void save()} />
      <Button label="Sign out on this phone" kind="secondary" onPress={onSignOut} />
    </Screen>
  );
}
