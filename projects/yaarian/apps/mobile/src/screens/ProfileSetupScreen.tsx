import type { ProfileCard } from "@yaarian/shared";
import { useEffect, useRef, useState } from "react";
import { Keyboard, StyleSheet, Text, View } from "react-native";

import type { ApiClient } from "../api/client";
import type { Catalog } from "../catalog";
import { messageFor } from "../hooks/useLoader";
import { Button, Chip, Field, Notice, Row, Screen } from "../ui/kit";
import { useBackButton } from "../ui/useBackButton";
import { useSpoken } from "../ui/useSpoken";
import { useText } from "../ui/useStyles";
import { interestName, languageName } from "../viewmodel/displayNames";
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
import { ConfirmScreen } from "./ConfirmScreen";

const UNLISTED_SELECTION_TEXT = "Please remove any language or interest that is no longer available.";
const sameSet = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((v) => b.includes(v));

function SetupBack({ onPress }: { onPress: () => void }) {
  useBackButton(onPress);
  return null;
}

/** Shown after registration, when the profile is missing, or from Settings ("Edit your profile"). */
export function ProfileSetupScreen({
  api,
  catalog,
  initial,
  onSaved,
  onBack,
  onSignOut,
  onDirtyChange,
  pendingLeave = false,
  onCancelLeave,
  onConfirmLeave,
  onSavingChange,
}: {
  api: ApiClient;
  catalog: Catalog;
  /** Present when editing an existing profile; languages, interests and bio start as saved. */
  initial?: ProfileCard;
  onSaved: (profile: ProfileCard) => void;
  onBack?: () => void;
  /** Always reachable during setup, so a user who cannot finish setup is never trapped. */
  onSignOut?: () => void;
  /** Told whether the person has unsaved changes (for tab switches). */
  onDirtyChange?: (dirty: boolean) => void;
  /** Parent requested leaving (e.g. tab tap) while dirty; confirmation renders over the kept form (F-T-055-61). */
  pendingLeave?: boolean;
  onCancelLeave?: () => void;
  onConfirmLeave?: () => void;
  onSavingChange?: (saving: boolean) => void;
}) {
  const look = useText();
  const [start] = useState<ProfileDraft>(() => (initial === undefined ? EMPTY_PROFILE_DRAFT : draftFromProfile(initial)));
  const [draft, setDraft] = useState<ProfileDraft>(start);
  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const saving = useRef(false);
  useSpoken(error);

  const isDirty = (value: ProfileDraft): boolean =>
    (value.bio ?? "") !== (start.bio ?? "") || !sameSet(value.languages, start.languages) || !sameSet(value.interests, start.interests);
  const applyDraft = (update: (current: ProfileDraft) => ProfileDraft) => {
    const next = update(latestDraft.current);
    latestDraft.current = next;
    onDirtyChange?.(isDirty(next));
    setDraft(next);
  };

  const bio = draft.bio ?? "";
  // Derived so changing and changing back counts as unchanged (F-T-055-65).
  const dirty = isDirty(draft);
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  const canSubmit = draft.languages.length > 0 && !busy;

  const languages = [...catalog.languages, ...draft.languages.filter((code) => !catalog.languages.includes(code))];
  const interests = [...catalog.interests, ...draft.interests.filter((slug) => !catalog.interests.includes(slug))];

  const save = async () => {
    if (saving.current) return;
    const current = latestDraft.current;
    const currentBio = current.bio ?? "";
    const currentBioChanged = currentBio !== (start.bio ?? "");
    if (currentBioChanged) {
      const bioCheck = validateBioDraft(currentBio);
      if (!bioCheck.ok) {
        setError(bioCheck.message);
        return;
      }
    }
    const update = buildProfileUpdate({ ...current, ...(currentBioChanged ? { bio: currentBio } : {}) }, catalog, currentBioChanged);
    if (update === null) {
      setError(UNLISTED_SELECTION_TEXT);
      return;
    }
    saving.current = true;
    setBusy(true);
    onSavingChange?.(true);
    setError(null);
    try {
      onSaved(await api.saveMyProfile(update));
    } catch (failure) {
      setError(messageFor(failure));
    } finally {
      saving.current = false;
      setBusy(false);
      onSavingChange?.(false);
    }
  };

  const askingLeave = (confirmLeave && onBack !== undefined) || pendingLeave;
  const handleBack = onBack === undefined ? undefined : () => (saving.current ? undefined : isDirty(latestDraft.current) ? setConfirmLeave(true) : onBack());
  // Dismiss keyboard when leave confirmation opens over the form (F-T-055-103).
  useEffect(() => {
    if (askingLeave) Keyboard.dismiss();
  }, [askingLeave]);
  // Hardware back follows the same rule as "Back" only when there is an `onBack` (F-T-055-101, 191).
  return (
    <View style={styles.root}>
      {handleBack === undefined || askingLeave ? null : <SetupBack onPress={handleBack} />}
      <View
        style={askingLeave ? styles.hidden : styles.root}
        accessibilityElementsHidden={askingLeave}
        importantForAccessibility={askingLeave ? "no-hide-descendants" : "auto"}
      >
        <Screen title={initial === undefined ? "Set up your profile" : "Edit your profile"} {...(handleBack === undefined ? {} : { onBack: handleBack })}>
          <Notice text={PROFILE_SETUP_HINT} />
          <Text style={look.strong}>Languages (pick at least one)</Text>
          <Row>
            {languages.map((code) => (
              <Chip
                key={code}
                label={languageName(code)}
                selected={draft.languages.includes(code)}
                disabled={busy}
                onPress={() => {
                  setError(null);
                  applyDraft((current) => toggleDraftLanguage(current, code, catalog));
                }}
              />
            ))}
          </Row>
          <Text style={look.strong}>Interests</Text>
          <Row>
            {interests.map((slug) => (
              <Chip
                key={slug}
                label={interestName(slug)}
                selected={draft.interests.includes(slug)}
                disabled={busy}
                onPress={() => {
                  setError(null);
                  applyDraft((current) => toggleDraftInterest(current, slug, catalog));
                }}
              />
            ))}
          </Row>
          <Field
            label={BIO_FIELD_LABEL}
            value={bio}
            editable={!busy}
            onChangeText={(text) => {
              setError(null);
              const next = { ...latestDraft.current, bio: text };
              latestDraft.current = next;
              onDirtyChange?.(isDirty(next));
              setDraft(next);
            }}
            multiline
            autoCapitalize="sentences"
          />
          <Notice text={BIO_FIELD_HINT} />
          <Text style={look.small}>{bioCountText(bio)}</Text>
          <Notice text={error} tone="error" live />
          <Button label="Save profile" disabled={!canSubmit} busy={busy} onPress={() => void save()} />
          {onSignOut === undefined ? null : <Button label="Sign out on this phone" kind="secondary" onPress={onSignOut} />}
        </Screen>
      </View>
      {askingLeave ? (
        <ConfirmScreen
          title="Leave?"
          text="Your changes are not saved."
          keepLabel="Keep editing"
          onKeep={() => {
            setConfirmLeave(false);
            onCancelLeave?.();
          }}
          goLabel="Leave"
          onGo={() => {
            setConfirmLeave(false);
            if (pendingLeave && onConfirmLeave !== undefined) onConfirmLeave();
            else onBack?.();
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 }, hidden: { display: "none" } });
