const field = (app: Mounted) => app.find("report words", ({type, props}) =>
  typeof type === "string" && typeof props.onChangeText === "function" && props.accessibilityLabel === "What happened? (optional)").props;
async function message(app: Mounted, index: number) {
  const buttons = app.drawn().filter(({type,props,words,touchable}) =>
    touchable && typeof type === "string" && typeof props.onClick === "function" && words === "Report message");
  expect(buttons).toHaveLength(2);
  buttons[index]!.props.onClick!(event);
  await app.pass(700);
  await press(app,"Harassment");
}
for(const os of ["ios","android"] as const) for(const late of [false,true]) for(const replace of [false,true]) {
  test("inherited submission "+os+" late="+late+" replacement="+replace, async()=>{
    const words = "Words in both forms";
    const {app,posts,outbox,said} = await openReport(os,words);
    await press(app,"Back");
    await message(app,1);
    expect(field(app).value).toBe(words);
    await press(app,"Send report");
    expect(posts).toHaveLength(1);
    if(late) await app.pass(timeout);
    await press(app,"Back");
    if(replace){
      await message(app,0);
      field(app).onChangeText!("different");
      await app.pass();
      field(app).onChangeText!(words);
      await app.pass();
      await press(app,"Back");
    }
    expect(outbox.hasOpenForm()).toBe(false);
    posts[0]!.resolve(ok());
    await app.pass(250);
    expect(said()).toBe(1);
    await message(app,1);
    const reopened = field(app).value;
    if(reopened===words) await press(app,"Send report");
    await press(app,"Back");
    await message(app,0);
    expect(field(app).value).toBe(words);
    expect({reopened, count:posts.length, bodies:posts.map(p=>p.body)}).toEqual({reopened:"",count:1,bodies:[posts[0]!.body]});
  });
}
