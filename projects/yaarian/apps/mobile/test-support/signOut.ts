/**
 * Both taps of a sign-out on the signed-in app (T-048): the button of a screen, then "Sign out for good" in the question.
 * `props` renders the app again each time. The half second before the second tap is the question screen's own, and is
 * tested there.
 */
export function askSignOut(props: () => object): () => void {
  const app = () => props() as { onSignOut: () => void; cover: { props: { onSignOut: () => void } } };
  app().onSignOut();
  return app().cover.props.onSignOut;
}
