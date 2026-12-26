import type { AccountId, ProfileCard } from "@yaarian/shared";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";

import type { ApiClient } from "../api/client";
import { ApiError } from "../api/errors";
import { CALL_START_ENABLED } from "../calls/rollout";
import { messageFor } from "../hooks/useLoader";
import { useResync } from "../hooks/useResync";
import { Button, Chip, Notice, PersonCircle, Row, Screen } from "../ui/kit";
import { commonLines, interestName, languageName } from "../viewmodel/displayNames";
import { PracticePart } from "../ui/PracticePart";
import { SafetyPanel } from "../ui/ReportPanel";
import { SaidError } from "../ui/SaidError";
import { radius, space } from "../ui/theme";
import { themed, useText } from "../ui/useStyles";
import { PROFILE_GONE_REPORT_TEXT } from "../viewmodel/goneTexts";
import type { PracticeDoor } from "../viewmodel/practiceAsk";
import type { SafetyOutbox } from "../viewmodel/safetyOutbox";
import { helloChoices, questionChoices, type IntroChoice } from "../viewmodel/discovery";
import { DISCOVERY_LABELS } from "../viewmodel/labels";
import { createLatestOnly } from "../viewmodel/latestOnly";

export interface ProfileScreenProps {
  api: ApiClient;
  profile: ProfileCard;
  /** The signed-in user's own languages and interests (null when unknown). */
  own: Pick<ProfileCard, "languages" | "interests"> | null;
  onBack: () => void;
  blockPeer?: (accountId: AccountId) => Promise<"ok" | "failed">;
  outbox?: SafetyOutbox | null;
  /** Practice calls; null while their screens are switched off. */
  practice?: PracticeDoor | null;
  /** Moves on when the profile is to be read again. */
  resyncs?: number;
  /** This person is not there any more, and no report of them is left to write. */
  onGone?: (accountId: AccountId) => void;
}

export function ProfileScreen({ api, profile, own, onBack, blockPeer, outbox = null, practice = null, resyncs = 0, onGone = onBack }: ProfileScreenProps) {
  const look = useText();
  const styles = useStyles();
  const choices = helloChoices(own, CALL_START_ENABLED);
  const questions = questionChoices();
  const [current, setCurrent] = useState<ProfileCard>(profile);
  const [choiceKey, setChoiceKey] = useState<string | null>(() => choices[0]?.key ?? null);
  const [choosingHello, setChoosingHello] = useState(false);
  const [asking, setAsking] = useState(false);
  const [questionKey, setQuestionKey] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const sendLock = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  const choice = choices.find((item) => item.key === choiceKey) ?? choices[0] ?? null;
  const question = questions.find((item) => item.key === questionKey) ?? null;

  /** Only the report form is left (F-T-052-252): the profile is gone, and the server still takes the report. */
  const [reportOnly, setReportOnly] = useState(false);
  const formOpen = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const reads = useRef(createLatestOnly());
  const check = () => {
    const mine = reads.current.begin();
    void api
      .getProfile(profile.accountId)
      .then((fresh) => {
        if (!mounted.current || !reads.current.isCurrent(mine) || !fresh || typeof fresh !== "object" || !("accountId" in fresh)) return;
        setCurrent(fresh);
      })
      .catch((failure: unknown) => {
        // A failed read closes nothing, and neither does an answer that a newer one or unmount has overtaken (F-T-052-287, 446).
        if (!mounted.current || !reads.current.isCurrent(mine) || !(failure instanceof ApiError && failure.code === "not_found")) return;
        if (formOpen.current || (outbox?.draft(profile.accountId) ?? "") !== "") setReportOnly(true); // as in a chat
        else onGone(profile.accountId);
      });
  };
  // At the tap too: a card of a list that was not read again can be of somebody who is gone (D-533).
  useEffect(() => {
    check();
  }, []);
  useResync(resyncs, check);

  const send = async (picked: IntroChoice | null) => {
    if (picked === null || sendLock.current) return;
    sendLock.current = true;
    setSending(true);
    try {
      await api.sendFriendRequest({ to: profile.accountId, ...picked.selection });
      setSent(true);
      setNotice("Friend request sent.");
      setAsking(false);
    } catch (failure) {
      setNotice(messageFor(failure));
    } finally {
      sendLock.current = false;
      setSending(false);
    }
  };

  return (
    <Screen title={reportOnly ? "Report" : current.handle} onBack={reportOnly ? () => onGone(profile.accountId) : onBack}>
      {reportOnly ? (
        <SaidError text={PROFILE_GONE_REPORT_TEXT} />
      ) : (
        <>
          <View style={styles.head}>
            <PersonCircle name={current.handle} />
            <View style={styles.meta}>
              {commonLines(own, current).map((line) => (
                <Text key={line} style={look.small}>{line}</Text>
              ))}
            </View>
          </View>
          <Row>
            {current.languages.map((code) => (
              <View key={`l:${code}`} style={styles.tag}>
                <Text style={look.small}>{languageName(code)}</Text>
              </View>
            ))}
            {current.interests.map((slug) => (
              <View key={`i:${slug}`} style={styles.tag}>
                <Text style={look.small}>{interestName(slug)}</Text>
              </View>
            ))}
          </Row>
          {current.bio === undefined ? null : (
            <View style={{ gap: 2 }}>
              <Text style={look.small}>In their own words</Text>
              <Text style={look.body}>{current.bio}</Text>
            </View>
          )}
          {sent ? (
            <Notice text={notice} live />
          ) : asking ? (
            <>
              {question === null ? null : (
                <View style={styles.preview}>
                  <Text style={look.small}>You will send:</Text>
                  <Text style={look.body}>{question.label}</Text>
                </View>
              )}
              <Button label="Send this question" disabled={question === null || sending} busy={sending} onPress={() => void send(question)} />
              <Notice text={notice} live />
              <Button label="Ask a question" kind="secondary" expanded={asking} disabled={sending} onPress={() => setAsking(false)} />
              <Row>
                {questions.map((item) => (
                  <Chip key={item.key} label={item.label} selected={questionKey === item.key} disabled={sending} onPress={() => setQuestionKey(item.key)} />
                ))}
              </Row>
            </>
          ) : (
            <>
              {choice === null ? null : (
                <View style={styles.preview}>
                  <Text style={look.small}>You will send:</Text>
                  <Text style={look.body}>{choice.label}</Text>
                </View>
              )}
              <Button label={DISCOVERY_LABELS.sendRequest} disabled={choice === null || sending} busy={sending} onPress={() => void send(choice)} />
              <Notice text={notice} live />
              <Row>
                <Button label="Choose other words" kind="link" expanded={choosingHello} disabled={sending} onPress={() => setChoosingHello((open) => !open)} />
                <Button label="Ask a question" kind="secondary" expanded={asking} disabled={sending} onPress={() => {
                  setChoosingHello(false);
                  setAsking(true);
                }} />
              </Row>
              {choosingHello ? (
                <>
                  <Text style={look.strong}>{DISCOVERY_LABELS.chooseIntro}</Text>
                  <Row>
                    {choices.map((item) => (
                      <Chip key={item.key} label={item.label} selected={choice?.key === item.key} disabled={sending} onPress={() => setChoiceKey(item.key)} />
                    ))}
                  </Row>
                </>
              ) : null}
            </>
          )}
          {practice === null ? null : <PracticePart key={profile.accountId} door={practice} profile={profile} own={own} />}
        </>
      )}
      <SafetyPanel
        api={api}
        target={{ accountId: profile.accountId, context: "profile" }}
        onBlocked={onBack}
        name={reportOnly ? null : current.handle}
        onOpenChange={(open) => (formOpen.current = open)}
        outbox={outbox}
        {...(blockPeer === undefined ? {} : { blockPeer })}
      />
    </Screen>
  );
}

const useStyles = themed((c) => ({
  head: { flexDirection: "row", alignItems: "center", gap: space.medium },
  meta: { flex: 1, gap: 2 },
  preview: { gap: 2 },
  tag: { backgroundColor: c.tint, borderRadius: radius.round, paddingVertical: 4, paddingHorizontal: space.small },
}));
