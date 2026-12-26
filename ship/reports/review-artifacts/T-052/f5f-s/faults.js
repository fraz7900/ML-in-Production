const fault=(from,to)=>({file:"SignedInApp.tsx",from,to});
const start='<Fragment key="banner">';
const key=condition=>fault(start,'<Fragment key={'+condition+' ? undefined : "banner"}>');
module.exports={
  guard:fault('{visibleThanks === null || outbox === null','{profile.data === null || visibleThanks === null || outbox === null'),
  waiting:key('profile.data === null && profile.errorCode !== "not_found"'),
  setup:key('profile.errorCode === "not_found"'),
  tabs:key('profile.data !== null && chatWith === null'),
  chat:key('profile.data !== null && chatWith !== null'),
  storage:fault('<Notice text={notice} tone={noticeTone} />','<Notice text={profile.data === null ? null : notice} tone={noticeTone} />'),
  unstable:fault(start,'<Fragment key={visibleThanks?.said ? "after" : "before"}>'),
};
