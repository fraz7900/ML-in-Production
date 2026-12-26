import { readInvitationCode } from "@yaarian/shared";
import { useEffect, useRef, useState } from "react";
import { AppState, Switch, Text, View } from "react-native";

import { Button, Field, Notice, Screen } from "../ui/kit";
import { useText } from "../ui/useStyles";
import { useSpoken } from "../ui/useSpoken";
import { CODE_MISSING_TEXT, CODE_REFUSED_TEXT, CODE_UNREADABLE_TEXT, INVITATION_LABEL, INVITATION_TEXT } from "../viewmodel/invitationTexts";
import { UPDATE_LINE, UPDATE_TEXT, UPDATE_TITLE } from "../viewmodel/updateTexts";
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
  /** `error` is good news: it says that the account is deleted (T-052). */
  goodNews?: boolean;
  /** Our server has said that this version is too old (T-051 H12b). */
  tooOld?: boolean;
  /** Our server has asked for an invitation code (T-051 H11). */
  invited?: boolean;
  /** Resolves to the value of `Existing-Account` when the server asks about the phone's account, else null. */
  onSubmit: (form: RegisterForm, closeAccount?: string, invitation?: string) => Promise<string | null>;
}

/** The registration as it went out, and the account that the server named for it. */
interface Asked {
  account: string;
  form: RegisterForm;
  invitation: string | undefined;
}

export function RegisterScreen({ busy, error, goodNews = false, tooOld = false, invited = false, onSubmit }: RegisterScreenProps) {
  // In memory only, and gone with the screen: the account the server named, with the registration that was asked about.
  const [asked, setAsked] = useState<Asked | null>(null);
  const look = useText();
  // Under that question the form says nothing; what is still true is said when it is seen again (F-T-051-360).
  const seen = asked === null;
  useSpoken(seen && tooOld ? `${UPDATE_TITLE}. ${UPDATE_TEXT}` : null);
  // The code lives here and nowhere else: it is gone with the screen.
  const [code, setCode] = useState("");
  const [unreadable, setUnreadable] = useState(false);
  // Whether the field still holds what went out: "This code doesn't work" is about that code only (F-T-051-52).
  const [asSent, setAsSent] = useState(false);
  // An unreadable code takes the old answer away until something is sent again (F-T-051-102).
  const [dropped, setDropped] = useState(false);
  const aboutCode = error === CODE_REFUSED_TEXT || error === CODE_MISSING_TEXT;
  // "Please update" once, with the notice (F-T-051-103); without the notice it is not true any more (238).
  const lineOfNotice = error === UPDATE_LINE;
  // On a form built anew the empty field still gets its line: it is true of what is there (F-T-053-441).
  const ofOtherCode = aboutCode && !asSent && !(error === CODE_MISSING_TEXT && code === "");
  const answered = dropped || lineOfNotice || ofOtherCode ? null : error;
  // Out of front, the field is empty: the picture that the task switcher keeps shows no code (F-T-051-247).
  const [away, setAway] = useState(false);
  useEffect(() => {
    const heard = AppState.addEventListener("change", (state) => setAway(state !== "active"));
    return () => heard.remove();
  }, []);
  const shownError = unreadable ? CODE_UNREADABLE_TEXT : answered;
  useSpoken(seen && invited ? INVITATION_TEXT : null);
  useSpoken(seen ? shownError : null);
  // What is there from the start must still come into a live line: Android reads nothing else (F-T-053-151).
  const [drawn, setDrawn] = useState(false);
  useEffect(() => setDrawn(true), []);
  const [form, setForm] = useState<RegisterForm>(EMPTY_REGISTER_FORM);
  // The account that the person said yes to.
  const [confirmed, setConfirmed] = useState<string | undefined>(undefined);
  // The question that is open now: the first of its two buttons that is tapped counts (F-T-048-397).
  const open = useRef<Asked | null>(null);
  const blocked = registerBlockers(form).length > 0;

  const send = async (sent: Omit<Asked, "account">, closeAccount: string | undefined) => {
    const account = await onSubmit(sent.form, closeAccount, sent.invitation);
    if (account === null) return;
    open.current = { ...sent, account };
    setAsked(open.current);
  };
  const submit = () => {
    // An empty field is no wrong code: it goes without one, and the server answers for itself (F-T-051-53).
    const invitation = invited && code.trim() !== "" ? readInvitationCode(code) : undefined;
    if (invitation === null) {
      setDropped(true);
      return setUnreadable(true); // not a code: it is not sent
    }
    setDropped(false);
    setAsSent(true);
    void send({ form, invitation }, confirmed);
  };
  const answer = (question: Asked, yes: boolean) => () => {
    if (open.current !== question) return;
    open.current = null;
    setAsked(null);
    if (!yes) return;
    setConfirmed(question.account);
    void send(question, question.account); // exactly what was asked about (F-T-048-396)
  };

  if (asked !== null) {
    return (
      <ConfirmScreen
        title={EXISTING_ACCOUNT_TITLE}
        text={EXISTING_ACCOUNT_TEXT}
        keepLabel={GO_BACK}
        onKeep={answer(asked, false)}
        goLabel={CLOSE_AND_MAKE}
        onGo={answer(asked, true)}
      />
    );
  }

  return (
    <Screen title="Welcome to Yaarian">
      {/* Both lines are always there, so that Android reads them out when they are filled. */}
      <Notice text={tooOld ? UPDATE_TITLE : null} tone="error" live />
      <Notice text={tooOld ? UPDATE_TEXT : null} live />
      <Text style={look.body}>Make friends and chat now; voice calls are coming soon.</Text>
      {/* While a request is out, nothing of it can be changed (F-T-048-396). */}
      <Field label="Choose a handle" value={form.handle} onChangeText={(handle) => setForm({ ...form, handle })} maxLength={20} editable={!busy} />
      <Notice text={HANDLE_ADVICE} />
      <Notice text={REGISTER_ADVICE} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Switch
          accessibilityLabel={ADULT_DECLARATION}
          value={form.declaredAdult}
          disabled={busy}
          onValueChange={(value) => setForm(toggleAdult(form, value))}
        />
        <Text style={[look.body, { flex: 1 }]}>{ADULT_DECLARATION}</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Switch
          accessibilityLabel={TERMS_ACCEPTANCE}
          value={form.acceptedTerms}
          disabled={busy}
          onValueChange={(acceptedTerms) => setForm({ ...form, acceptedTerms })}
        />
        <Text style={[look.body, { flex: 1 }]}>{TERMS_ACCEPTANCE}</Text>
      </View>
      <Notice text={invited ? INVITATION_TEXT : null} live />
      {invited ? (
        <Field
          label={INVITATION_LABEL}
          value={away ? "" : code}
          onChangeText={(typed) => {
            setCode(typed);
            setUnreadable(false);
            setAsSent(false);
          }}
          capitals
          editable={!busy}
          spellCheck={false}
          autoComplete="off"
          textContentType="none"
          importantForAutofill="no"
        />
      ) : null}
      <Notice text={drawn ? shownError : null} tone={goodNews ? "info" : "error"} live selectable />
      <Button label="Continue" disabled={blocked || busy} onPress={submit} />
    </Screen>
  );
}
