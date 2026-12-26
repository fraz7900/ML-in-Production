import type { ProfileCard } from "@yaarian/shared";
import { useRef, useState } from "react";
import { Text } from "react-native";

import type { ApiClient } from "../api/client";
import type { Catalog } from "../catalog";
import { messageFor } from "../hooks/useLoader";
import { Button, Chip, Field, Notice, Row, Screen } from "../ui/kit";
import { useText } from "../ui/useStyles";
import {
  BIO_FIELD_HINT,
  BIO_FIELD_LABEL,
  EMPTY_PROFILE_DRAFT,
  PROFILE_SETUP_HINT,
  bioCountText,
  buildProfileUpdate,
  draftFromProfile,
  toggleDraftInterest,
  toggleDraftLanguage,
  validateBioDraft,
  type ProfileDraft,
} from "../viewmodel/profileSetup";

/** Shown after registration, when the profile is missing, or from Settings ("Edit your profile"). */
export function ProfileSetupScreen({
  api,
  catalog,
  initial,
  onSaved,
  onBack,
  onSignOut,
}: {
  api: ApiClient;
  catalog: Catalog;
  /** Present when editing an existing profile; languages, interests and bio start as saved. */
  initial?: ProfileCard;
  onSaved: (profile: ProfileCard) => void;
  onBack?: () => void;
  /** Always reachable during setup, so a user who cannot finish setup is never trapped. */
  onSignOut?: () => void;
}) {
  const look = useText();
  const [draft, setDraft] = useState<ProfileDraft>(() => (initial === undefined ? EMPTY_PROFILE_DRAFT : draftFromProfile(initial)));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const bio = draft.bio ?? "";
  const canSubmit = draft.languages.length > 0 && !busy;

  const save = async () => {
    if (saving.current) return;
    const bioCheck = validateBioDraft(bio);
    if (!bioCheck.ok) {
      setError(bioCheck.message);
      return;
    }
    const update = buildProfileUpdate({ ...draft, bio }, catalog);
    if (update === null) return;
    saving.current = true;
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.saveMyProfile(update));
    } catch (failure) {
      setError(messageFor(failure));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  return (
    <Screen title={initial === undefined ? "Set up your profile" : "Edit your profile"} {...(onBack === undefined ? {} : { onBack })}>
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
      <Field label={BIO_FIELD_LABEL} value={bio} onChangeText={(text) => {
        setError(null);
        setDraft((current) => ({ ...current, bio: text }));
      }} multiline autoCapitalize="sentences" />
      <Notice text={BIO_FIELD_HINT} />
      <Text style={look.small}>{bioCountText(bio)}</Text>
      <Notice text={error} tone="error" live />
      <Button label="Save profile" disabled={!canSubmit} busy={busy} onPress={() => void save()} />
      {onSignOut === undefined ? null : <Button label="Sign out on this phone" kind="secondary" onPress={onSignOut} />}
    </Screen>
  );
}
