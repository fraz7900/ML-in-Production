import { useState } from "react";
import { Switch, Text, View } from "react-native";

import { Button, Field, Notice, Screen } from "../ui/kit";
import { useSpoken } from "../ui/useSpoken";
import { UPDATE_TEXT, UPDATE_TITLE } from "../viewmodel/updateTexts";
import { CLOSE_AND_MAKE, EXISTING_ACCOUNT_TEXT, EXISTING_ACCOUNT_TITLE, GO_BACK, REGISTER_ADVICE } from "../viewmodel/accountTexts";
import {
  ADULT_DECLARATION,
  EMPTY_REGISTER_FORM,
  HANDLE_ADVICE,
  TERMS_ACCEPTANCE,
  registerBlockers,
  toggleAdult,
  type RegisterForm,
} from "../viewmodel/register";
import { ConfirmScreen } from "./ConfirmScreen";

export interface RegisterScreenProps {
  busy: boolean;
  error: string | null;
  /** Our server has said that this version is too old (T-051 H12b). */
  tooOld?: boolean;
  /** Resolves to the value of `Existing-Account` when the server asks about the phone's account, else null. */
  onSubmit: (form: RegisterForm, closeAccount?: string) => Promise<string | null>;
}

export function RegisterScreen({ busy, error, tooOld = false, onSubmit }: RegisterScreenProps) {
  useSpoken(tooOld ? `${UPDATE_TITLE}. ${UPDATE_TEXT}` : null);
  const [form, setForm] = useState<RegisterForm>(EMPTY_REGISTER_FORM);
  // In memory only, and gone with the screen: the account the server named, and the one the person said yes to.
  const [asked, setAsked] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<string | undefined>(undefined);
  const blocked = registerBlockers(form).length > 0;

  const send = async (closeAccount: string | undefined) => {
    const existing = await onSubmit(form, closeAccount);
    if (existing !== null) setAsked(existing);
  };

  if (asked !== null) {
    return (
      <ConfirmScreen
        title={EXISTING_ACCOUNT_TITLE}
        text={EXISTING_ACCOUNT_TEXT}
        keepLabel={GO_BACK}
        onKeep={() => setAsked(null)}
        goLabel={CLOSE_AND_MAKE}
        onGo={() => {
          setAsked(null);
          setConfirmed(asked);
          void send(asked);
        }}
      />
    );
  }

  return (
    <Screen title="Welcome to Yaarian">
      {/* Both lines are always there, so that Android reads them out when they are filled. */}
      <Notice text={tooOld ? UPDATE_TITLE : null} tone="error" live />
      <Notice text={tooOld ? UPDATE_TEXT : null} live />
      <Text>Make friends first. Voice calls only unlock between friends who both want them.</Text>
      <Field label="Choose a handle" value={form.handle} onChangeText={(handle) => setForm({ ...form, handle })} maxLength={20} />
      <Notice text={HANDLE_ADVICE} />
      <Notice text={REGISTER_ADVICE} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Switch
          accessibilityLabel={ADULT_DECLARATION}
          value={form.declaredAdult}
          onValueChange={(value) => setForm(toggleAdult(form, value))}
        />
        <Text style={{ flex: 1 }}>{ADULT_DECLARATION}</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Switch
          accessibilityLabel={TERMS_ACCEPTANCE}
          value={form.acceptedTerms}
          onValueChange={(acceptedTerms) => setForm({ ...form, acceptedTerms })}
        />
        <Text style={{ flex: 1 }}>{TERMS_ACCEPTANCE}</Text>
      </View>
      <Notice text={error} tone="error" />
      <Button label="Continue" disabled={blocked || busy} onPress={() => void send(confirmed)} />
    </Screen>
  );
}
