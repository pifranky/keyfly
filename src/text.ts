// Conservative terminal cell widths, without a runtime wcwidth dependency.
// Emoji sequences may reserve extra room, but cannot make the prompt wrap.
export function characterWidth(ch: string): number {
  const cp = ch.codePointAt(0) ?? 0;
  if (cp === 0x20e3) {
    return 1; // keycap mark widens its preceding digit
  }
  if (/[\p{Mark}\p{Default_Ignorable_Code_Point}]/u.test(ch)) {
    return 0;
  }
  if (/\p{Extended_Pictographic}/u.test(ch) || (cp >= 0x1f1e6 && cp <= 0x1f1ff) ||
      cp >= 0x1100 && (
        cp <= 0x115f || cp === 0x2329 || cp === 0x232a ||
        cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f ||
        cp >= 0xac00 && cp <= 0xd7a3 || cp >= 0xf900 && cp <= 0xfaff ||
        cp >= 0xfe10 && cp <= 0xfe19 || cp >= 0xfe30 && cp <= 0xfe6f ||
        cp >= 0xff00 && cp <= 0xff60 || cp >= 0xffe0 && cp <= 0xffe6 ||
        cp >= 0x1b000 && cp <= 0x1b2ff || cp >= 0x20000 && cp <= 0x3fffd
      )) {
    return 2;
  }
  return 1;
}

export function textWidth(text: string): number {
  return Array.from(text).reduce((sum, ch) => sum + characterWidth(ch), 0);
}

export function fitText(text: string, width: number): string {
  let result = "";
  let used = 0;
  for (const ch of text) {
    const size = characterWidth(ch);
    if (used + size > width) {
      break;
    }
    result += ch;
    used += size;
  }
  return result;
}
