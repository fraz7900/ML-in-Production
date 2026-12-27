import {execFileSync} from 'node:child_process';
const {REV,FAULT} = process.env;
function change(src,from,to) {
  if (src.split(from).length !== 2) throw Error('source drift '+from);
  return src.replace(from,()=>to);
}
export default {
  test: {testTimeout:15000,hookTimeout:15000},
  plugins: [{name:'observe-talk',enforce:'pre',transform(src,id) {
    if (/\/src\/talk\/(routes|accept-beside|block-closing)\.test\.ts$/.test(id)) {
      if (REV==='prev') src=execFileSync('git',['show','fcb7337f98e8c268fb970a8adc190ccf16e0f945:projects/yaarian/services/backend/src/talk/accept-beside.test.ts'],{encoding:'utf8'});
      return src+'\nprocess.stderr.write("TEST '+REV+' '+FAULT+'\\n");';
    }
    if (FAULT==='exclusive' && id.endsWith('/src/talk/end.ts')) {
      return change(src,'await lockPairKeys(db, [two.requester, two.recipient], "shared");',
        'process.stderr.write("REVIEW cancel requesting exclusive pair\\n"); await lockPairKeys(db, [two.requester, two.recipient], "exclusive"); process.stderr.write("REVIEW cancel got pair\\n");');
    }
    if (FAULT==='skipquick' && id.endsWith('/src/talk/routes.ts')) {
      return change(src,'await lockTalkKeys(db, ask.me, ask.to);',
        'if ((await db.query("SHOW application_name")).rows[0].application_name.startsWith("t029_quick_")) process.stderr.write("REVIEW quick bypassed talk keys\\n"); else await lockTalkKeys(db, ask.me, ask.to);');
    }
  }}]
};
