import * as shared from '../../projects/yaarian/packages/shared/dist/index.js';

const opaque = (prefix) => `${prefix}_${'a'.repeat(64)}`;
const uuid = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const accountId = opaque('acct');
const friendshipId = opaque('fshp');
const callId = opaque('call');
const interests = Array.from({length: shared.MAX_INTERESTS}, (_, i) => 'a'.repeat(31) + String.fromCharCode(97 + i));
const languages = Array.from({length: shared.MAX_LANGUAGES}, (_, i) => 'aa' + String.fromCharCode(97 + i));
const consent = {friendshipId, enabled: false};
const report = {targetAccountId: accountId, category: 'threats_or_violence', text: '𐐀'.repeat(shared.REPORT_TEXT_MAX_LENGTH / 2)};
const cases = {
  RegisterRequest: {installId: uuid, clientVersion: '9999.9999.9999', handle: 'a'.repeat(20), declaredAdult: true, acceptedTermsVersion: '2026-12-27'},
  ProfileUpdate: {interests, languages, bio: '𐐀'.repeat(shared.BIO_MAX_LENGTH)},
  FriendRequestCreate: {to: accountId, introPromptId: 'shared_interest', introInterest: interests[0]},
  FriendRequestAction: {requestId: opaque('freq'), action: 'decline'},
  SendChatMessage: {friendshipId, text: '𐐀'.repeat(shared.CHAT_MESSAGE_MAX_LENGTH / 2)},
  CallConsentUpdate: consent,
  CallConsentConfirm: {receipt: 'cr1_' + 'a'.repeat(341) + 'A'},
  OrderedConsentUpdate: {...consent, writer: uuid, op: uuid, writeSeq: Number.MAX_SAFE_INTEGER, base: Number.MAX_SAFE_INTEGER, era: Number.MAX_SAFE_INTEGER},
  CallSettingsUpdate: {receiveCalls: false, quietHours: {startUtcMinute: 1439, endUtcMinute: 1438}},
  CallRequest: {friendshipId},
  CallAction: {callId, action: 'decline'},
  RoomTokenRequest: {callId},
  Block: {accountId},
  Report: {...report, context: 'chat', messageId: opaque('msg')},
  TalkRequestCreate: {kind: 'practice', to: accountId, language: 'aaa', promptId: 'practice_together', idempotencyKey: uuid},
  TalkRequestAction: {requestId: opaque('treq'), action: 'decline'},
  PracticeSettings: {requestsOn: false},
};

const escaped = (json, keys) => json.replace(/"([^"\\]*)"(:?)/gu, (full, text, colon) => {
  if (colon && !keys) return full;
  return `"${text.replace(/[\s\S]/g, (unit) => '\\u' + unit.charCodeAt(0).toString(16).padStart(4, '0'))}"${colon}`;
});

for (const [schema, input] of Object.entries(cases)) {
  const json = JSON.stringify(shared[schema].parse(input));
  const values = escaped(json, false);
  const keys = escaped(json, true);
  shared[schema].parse(JSON.parse(keys));
  console.log(`| \`${schema}\` | ${Buffer.byteLength(json)} | ${values.length} | ${keys.length} |`);
}
const query = shared.DiscoveryQuery.parse({interests, languages, cursor: 'a'.repeat(256), limit: shared.DISCOVERY_PAGE_MAX});
const params = new URLSearchParams();
for (const interest of query.interests) params.append('interests', interest);
for (const language of query.languages) params.append('languages', language);
params.set('cursor', query.cursor);
params.set('limit', String(query.limit));
console.log('Discovery request target bytes', `/v1/discovery?${params}`.length);
