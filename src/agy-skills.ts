/**
 * Before 4.17.18, AFK sent a skill picked from the slash menu as this bracketed request
 * (the retired Antigravity server loaded skills through a lookup_skill tool). Earlier turns
 * carried over as text keep that spelling, so restore the `/name` the person typed.
 */
export function restoreAgySkillShortcuts(text: string): string {
  return text.replace(/(^|\s)\[Use the ([a-z0-9][a-z0-9-]{0,63}) skill with lookup_skill and follow its instructions\](?=\s|$)/g, "$1/$2");
}
