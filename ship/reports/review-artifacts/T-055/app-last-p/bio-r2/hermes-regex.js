// Review only: the patterns of bio.ts for the compiler of Hermes, which refuses a pattern that it does not know.
var all = [
  /\s+/gu,
  /(?:\u200c|\u200d){2}|^(?:\u200c|\u200d|\s)+$/u,
  /\u200c|\u200d/gu,
  /@|:\/\/|\bwww\b/iu,
  /[a-z0-9](?:\.|\s\.\s?)(?:com|net|org|info|biz|app|dev|io|me|co|tv|gg|ly|xyz|link|site|online|chat|pk|in|uk|us|ca|de|ae)(?![a-z0-9])/iu,
  /\d(?:[\s().+/\-\u2010-\u2015]*\d){6}/u,
];
print(all.length);
