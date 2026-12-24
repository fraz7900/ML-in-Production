
test("guide sentence 6: a person who answers the question at 4:00 at once can not tap again before End at 5:10", async () => {
  const w = await world();
  const { a } = w;
  await connect(w);
  await wait(10);
  press(a.notices(), HEAR_LABEL);
  await wait(233);
  expect(textsOf(a.notices())).toEqual(["4:03", HEAR_AGAIN_TEXT]);
  press(a.notices(), HEAR_LABEL); // as the sentence says
  a.took();
  await wait(60);
  // The reader wants a tap within the last 60 s before End, and End at 5:10 or later.
  expect([textsOf(a.notices()), findAll(a.notices(), Button).some((item) => item.props.label === HEAR_LABEL)]).toEqual([["5:03", HEAR_AGAIN_TEXT], true]);
});
