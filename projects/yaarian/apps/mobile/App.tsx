import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { ActivityIndicator, AppState, StyleSheet, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { callRuntimeFor } from "./src/calls/callScope";
import { watchForeground } from "./src/calls/refreshTriggers";
import { loadBackendOrigins, resolveAppEnvironment, type AppEnvironment } from "./src/config";
import { ConfirmScreen } from "./src/screens/ConfirmScreen";
import { DeleteScreen } from "./src/screens/DeleteScreen";
import { RegisterScreen } from "./src/screens/RegisterScreen";
import { SignOutQuestion } from "./src/screens/SignOutQuestion";
import { appOwnerFor, deviceSessionStore } from "./src/session/appOwner";
import type { SessionStore } from "./src/session/sessionStore";
import { SuspendedScreen } from "./src/screens/SuspendedScreen";
import { SignedInApp } from "./src/SignedInApp";
import { Button, Notice, Screen } from "./src/ui/kit";
import { SaidError } from "./src/ui/SaidError";
import { useLeaveQuestion } from "./src/ui/useLeaveQuestion";
import { themed, useColours } from "./src/ui/useStyles";
import { GIVE_UP, MAKE_NEW_ACCOUNT, STORAGE_CLEAR_TEXT, STORAGE_READ_TEXT, TRY_AGAIN } from "./src/viewmodel/accountTexts";
import { overlayShown } from "./src/viewmodel/callUi";
import { DELETE_ENTRY, DELETE_UNKNOWN_TEXT } from"./src/viewmodel/deletionTexts";

export interface AppRootProps {
  origins: { http: string; ws: string };
  store: SessionStore;
  fetchImpl?: typeof fetch;
  /** The build environment (null when unknown: call credentials then fail closed). */
  environment?: AppEnvironment | null;
}

const useStyles = themed((c) => ({ waiting: { flex: 1, justifyContent: "center", backgroundColor: c.page } }));

/** The signed-in or signed-out app for an already validated backend origin. */
export function AppRoot({ origins, store, fetchImpl, environment = null }: AppRootProps) {
  // The sign-in belongs to the running app, not to this screen (D-342): appearing shows it, and going away takes only
  // this screen's own listeners with it.
  const { auth, api, scopes, update, retryLoad, screenShown } = appOwnerFor(store, { origins, fetchImpl });
  const view = useSyncExternalStore(auth.subscribe, auth.getView);
  const updateState = useSyncExternalStore(update.subscribe, update.getState);

  useEffect(() => screenShown(), [screenShown]);
  const styles = useStyles();
  const colour = useColours();

  useEffect(
    () =>
      watchForeground(AppState, () => {
        auth.onForeground();
        update.front();
      }),
    [auth, update],
  );

  const leaving = useLeaveQuestion(view, auth.getView, auth.forgottenCount);
  const { question } = leaving;

  const { state } = view;
  if (state.kind === "loading") {
    return (
      <View style={styles.waiting}>
        <ActivityIndicator color={colour.action} />
      </View>
    );
  }
  if (state.kind === "storageError") {
    if (question !== null) {
      const tryAgain = () => {
        leaving.close();
        void retryLoad();
      };
      return (
        <ConfirmScreen
          title="Yaarian"
          text={STORAGE_READ_TEXT}
          keepLabel={TRY_AGAIN}
          onKeep={tryAgain}
          goLabel={GIVE_UP}
          onGo={leaving.confirm(question, () => void auth.startOver())}
        />
      );
    }
    return (
      <Screen title="Yaarian">
        <Notice text={STORAGE_READ_TEXT} tone="error" />
        <Button label={TRY_AGAIN} onPress={retryLoad} />
        <Button label={MAKE_NEW_ACCOUNT} kind="secondary" onPress={() => leaving.ask({ kind: "giveUp" })} />
      </Screen>
    );
  }
  if (state.kind === "signingOut") {
    if (!state.failed) {
      // A slow clearing does not keep the good news back; registration waits for its end (F-T-052-253).
      if (view.error !== null) {
        return (
          <Screen title="Yaarian">
            <SaidError text={view.error} good />
            <ActivityIndicator color={colour.action} />
          </Screen>
        );
      }
      return (
        <View style={styles.waiting}>
          <ActivityIndicator color={colour.action} />
        </View>
      );
    }
    return (
      <Screen title="Yaarian">
        <SaidError text={view.error ?? STORAGE_CLEAR_TEXT} />
        <Button label="Try again" onPress={() => void auth.retrySignOut()} />
      </Screen>
    );
  }
  if (state.kind === "signedOut") {
    return (
      <RegisterScreen
        busy={view.busy}
        error={view.error}
        goodNews={view.goodNews}
        tooOld={updateState !== "none"}
        invited={view.invited}
        onSubmit={(form, closeAccount, invitation) => auth.register(form, closeAccount, invitation)}
      />
    );
  }
  const scope = scopes.current();
  const { accountId, sessionToken } = state.session;
  const calls = () => (scope === null ? null : (callRuntimeFor(scope, { selfId: accountId, environment })?.controller ?? null));
  // Read at the tap or at the answer: a call that rings in that moment wins (F-T-048-381).
  const callUp = () => {
    const shown = calls()?.snapshot();
    return shown !== undefined && overlayShown(shown);
  };
  const askDelete = () => leaving.ask({ kind: "delete", token: sessionToken, barred: view.barred !== null });
  // Once the request is out nothing but its answer closes the screen, judged now and not by what is drawn (F-T-052-131).
  const unlessSending = (run: () => void) => () => {
    if (auth.getView().deletion !== "sending") run();
  };
  // One place for the screen, over whatever is beneath, so that it is never built anew (F-T-052-134).
  const deleteScreen =
    question?.kind !== "delete" ? null : (
      <View key="delete" style={StyleSheet.absoluteFill}>
        <DeleteScreen
          calls={view.barred === null ? calls() : null}
          deletion={view.deletion}
          barred={view.barred !== null}
          onKeep={leaving.act(
            question,
            unlessSending(() => {
              auth.forgetDeletion();
              leaving.close();
            }),
          )}
          onCall={leaving.act(question, unlessSending(leaving.putAside))}
          // After a failure the call that came meanwhile is on top at once; the app's own line says what is known.
          onDelete={leaving.act(question, () => void auth.deleteAccount().then(() => callUp() && leaving.act(question, leaving.putAside)()))}
        />
      </View>
    );
  const over = (beneath: ReactNode) =>
    deleteScreen === null ? (
      beneath
    ) : (
      <>
        {beneath}
        {deleteScreen}
      </>
    );
  // Instead of the whole app, so that no screen, notice or sound of it comes through; its socket closes with it.
  if (view.barred !== null) {
    // The yes counts for the account it was asked about, and only while that one is still suspended (F-T-053-361).
    const signOutBarred = () => {
      if (auth.token() === sessionToken && auth.getView().barred !== null) void auth.signOut();
    };
    return over(
      deleteScreen === null ? <SuspendedScreen barred={view.barred} onCheck={() => auth.checkAccount()} onSignOut={signOutBarred} onDelete={askDelete} unknown={view.deletion === "unknown"} /> : null,
    );
  }
  const unknown = view.deletion === "unknown";
  // Both lines: what is not known about the deletion does not hide what the phone could not do (F-T-052-133).
  const notice = [unknown ? DELETE_UNKNOWN_TEXT : null, view.notice].filter((line) => line !== null).join("\n");
  // No signed-in app without the session's live scope (F-T-048-487): only a 401 that is held while a deletion is open
  // closes it under a sign-in, and nothing of the app may send or listen any more then.
  if (scope === null) {
    // Not under the delete screen: a screen reader would find it there (F-T-048-506).
    return over(
      deleteScreen === null ? (
        <Screen title="Yaarian">
          <Notice text={notice === "" ? null : notice} tone="error" />
          <Button label={DELETE_ENTRY} kind="secondary" onPress={askDelete} />
        </Screen>
      ) : null,
    );
  }
  return over(
    <SignedInApp
      api={api}
      session={state.session}
      wsOrigin={origins.ws}
      notice={notice === "" ? null : notice}
      noticeTone={!unknown && view.saveStatus === "pending" ? "info" : "error"}
      callsOut={view.deletion === "sending"}
      // Not over a call's screen.
      onSignOut={() => {
        if (!callUp()) leaving.ask({ kind: "signOut", token: sessionToken });
      }}
      onDelete={() => {
        if (!callUp()) askDelete();
      }}
      onOnline={() => auth.connectionAccepted()}
      onStood={() => auth.connectionOpened()}
      onRefused={(accepted) => auth.connectionRefused(sessionToken, accepted)}
      // Under the delete screen an empty cover keeps the app out of reach.
      cover={
        question === null ? null : question.kind === "delete" ? (
          <></>
        ) : (
          <SignOutQuestion
            calls={calls()}
            onStay={leaving.close}
            onSignOut={leaving.confirm(question, () => void auth.signOut())}
            onDelete={leaving.confirm(question, askDelete)}
          />
        )
      }
      environment={environment}
      update={updateState}
      follows={update}
      onUpdateNotNow={() => update.notNow()}
      scope={scope}
    />,
  );
}

export default function App() {
  const origins = useMemo(loadBackendOrigins, []);
  const environment = useMemo(() => resolveAppEnvironment(process.env.EXPO_PUBLIC_APP_ENV, __DEV__), []);
  return (
    <SafeAreaProvider>
      {origins.ok ? (
        <AppRoot origins={origins} store={deviceSessionStore} environment={environment} />
      ) : (
        <Screen title="Yaarian">
          <Notice text={`This build can't start: ${origins.reason}.`} tone="error" />
        </Screen>
      )}
    </SafeAreaProvider>
  );
}
