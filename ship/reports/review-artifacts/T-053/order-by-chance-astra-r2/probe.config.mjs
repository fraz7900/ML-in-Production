const step = Number(process.env.BACK_MS);
const direction = process.env.SECOND;
const fault = process.env.FAULT;
if (![0,1000,5000].includes(step) || !["lower","higher"].includes(direction) ||
    !["none","follow","swap"].includes(fault)) throw Error("invalid probe");
const setup = `
    const prior = await sql("SELECT count(*)::int AS n FROM reports");
    console.log("prior rows", prior[0].n);
    expect(prior[0].n).toBe(0);
    await sql(\`
      CREATE TABLE probe_origin AS SELECT date_trunc('milliseconds', clock_timestamp()) AS t, 0 AS n;
      CREATE FUNCTION probe_pair() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE k int; stamp timestamptz;
      BEGIN
        UPDATE probe_origin SET n=n+1 RETURNING n, t INTO k,stamp;
        stamp := stamp - (k-1)*interval '${step} milliseconds';
        NEW.id := 'rpt_' || lpad((5000 + (k-1)*${direction === "lower" ? "(-1)" : "1"})::text,24,'0');
        NEW.retain_until := stamp + (NEW.retain_until - NEW.created_at);
        NEW.created_at := stamp;
        RETURN NEW;
      END $$;
      CREATE TRIGGER stamp_reports BEFORE INSERT ON reports FOR EACH ROW
        WHEN (NEW.context='profile') EXECUTE FUNCTION probe_pair();
      ${fault === "follow" ? `
      CREATE FUNCTION probe_follow() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        UPDATE reports SET bio=NULLIF(NEW.bio,'') WHERE target=NEW.id AND context='profile';
        RETURN NEW;
      END $$;
      CREATE TRIGGER follow_bio AFTER UPDATE OF bio ON accounts FOR EACH ROW
        WHEN (OLD.bio IS DISTINCT FROM NEW.bio) EXECUTE FUNCTION probe_follow();` : ""}
    \`);
`;
const observe = `
    ${fault === "swap" ? `await sql("UPDATE reports SET bio=CASE WHEN bio IS NULL THEN 'What I said then.' ELSE NULL END");` : ""}
    const measured = await sql(\`
      SELECT (extract(epoch from (a.created_at-b.created_at))*1000)::int AS back,
        b.id<a.id AS lower, a.bio AS original_row, b.bio AS next_row
      FROM reports a JOIN reports b ON a.id<>b.id
      WHERE a.id='rpt_'||lpad('5000',24,'0')
    \`);
    console.log('probe',JSON.stringify(measured));
    expect(measured).toMatchObject([{back:${step},lower:${direction==="lower"}}]);
`;
export default {
  test: {testTimeout:15000, hookTimeout:15000},
  plugins:[{name:"bio-probe", enforce:"pre", transform(code,id) {
    if (!id.endsWith("/services/backend/src/bio-opener.test.ts")) return;
    const start = 'await write(b, "What I said then.");';
    const read = 'expect(await sql("SELECT context, bio FROM reports ORDER BY id = $1 DESC"';
    for (const m of [start,read]) if (code.split(m).length!==2) throw Error("missing marker");
    return code.replace(start,()=>setup+start).replace(read,()=>observe+read);
  }}]
};
