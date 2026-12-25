import { useState } from "react";
import { Switch, Text, View } from "react-native";

import { Button, Field, Notice, Screen } from "../ui/kit";
import { REGISTER_ADVICE } from "../viewmodel/accountTexts";
import {
  ADULT_DECLARATION,
  EMPTY_REGISTER_FORM,
  HANDLE_ADVICE,
  TERMS_ACCEPTANCE,
  registerBlockers,
  toggleAdult,
  type RegisterForm,
} from "../viewmodel/register";

export interface RegisterScreenProps {
  busy: boolean;
  error: string | null;
  onSubmit: (form: RegisterForm) => void;
}

export function RegisterScreen({ busy, error, onSubmit }: RegisterScreenProps) {
  const [form, setForm] = useState<RegisterForm>(EMPTY_REGISTER_FORM);
  const blocked = registerBlockers(form).length > 0;

  return (
    <Screen title="Welcome to Yaarian">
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
      <Button label="Continue" disabled={blocked || busy} onPress={() => onSubmit(form)} />
    </Screen>
  );
}
