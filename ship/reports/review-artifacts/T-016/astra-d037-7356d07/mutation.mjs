const mode = process.env.PROBE;
const edits = {
  M2: ["AND nonce = $2 AND state = 'sending'\",", "AND nonce = $2\","],
  M3: ['    if (!live) return "refused";\n', '']
};
export default { plugins: [{
  name: 'D037-review',
  enforce:'pre',
  transform(code,id) {
    if(!id.endsWith('/src/rooms/media.ts')) return;
    const [from,to]=edits[mode];
    if (code.split(from).length!==2) throw Error('invalid match');
    console.log(mode, 'in-memory change', JSON.stringify(from),'->', JSON.stringify(to));
    return {code:code.replace(from,to),map:null};
  }
}]};
