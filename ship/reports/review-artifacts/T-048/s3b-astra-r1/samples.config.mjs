// Use only with mutation.test.ts. Both selected tests should fail.
export default {
  plugins: [{
    name: 'sample-regressions',
    enforce: 'pre',
    transform(code,id) {
      if(id.endsWith('/src/auth/replace.ts')) return code.replace('SELECT $2, kind, restricted_until FROM', 'SELECT $2, kind, NULL FROM')
      if(id.endsWith('/src/friends.ts')) return code.replace("WHEN r.expires_at <= clock_timestamp() THEN 'expired'", "WHEN false THEN 'expired'")
    }
  }]
}
