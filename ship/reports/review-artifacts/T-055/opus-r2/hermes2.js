// Review only: the patterns of bio.ts at 78f44b52 for Hermes' compiler, which refuses a pattern that it does not know. Not run.
var YEAR = "(?:19|20)\\d\\d";
var all = [
  /[\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/gu,
  /\s+/gu,
  /[\p{Cc}\p{Cs}\p{Co}]|(?!\u200c|\u200d)\p{Cf}/u,
  /\u034f|\u115f|\u1160|\u17b4|\u17b5|[\u180b-\u180d]|\u180f|\u2800|\u3164|\uffa0|\ufffc|\ufffd|\u{16fe4}|\u{1d159}|[\u{e0100}-\u{e01ef}]/u,
  /\u200c|\u200d/u,
  /^[\ufe00-\ufe0f]$/u,
  /^\p{M}$/u,
  /[^\p{M}\u200c\u200d\s]/u,
  /^\p{Nd}$/u,
  /[\p{M}\u200c\u200d]/gu,
  /\p{Nd}/gu,
  /@[\p{L}\p{N}_]|:\/\/|\bwww\b/iu,
  /[\p{L}\p{N}](?:[.\u3002]|\s[.\u3002]\s?)(?:com|net|org|info|biz|app|dev|io|co|tv|gg|ly|xyz|ee|ai|pk|uk|ru|ir|sa|ae|gov|edu)(?![\p{L}\p{N}])|(?:^|[^\p{L}\p{N}])t\.me(?![\p{L}\p{N}])/iu,
  /[\p{L}\p{N}]{2}[.\u3002](?:in|me|us|de|ca|online|chat|link|site|page|bio|club|live|shop|store|blog|world)(?![\p{L}\p{N}])/u,
  /\d(?:[\s().,:'\u2019+/_\-\u2010-\u2015\u2212\u00b7\u06d4]*\d){6,}/gu,
  /^(?:19|20)\d\d(?:[\s,/\-\u2013]+(?:19|20)\d\d)*$/u,
  /^\d{1,2}([./\-])\d{1,2}\1(?:19|20)\d\d$/u,
  /^[0-2]?\d[.:][0-5]\d\s?[\-\u2013]\s?[0-2]?\d[.:][0-5]\d$/u,
  /^\d{1,3}(?:[\s,.]000)+$/u,
];
print(all.length);
