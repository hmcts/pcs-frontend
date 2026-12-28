import type { PaperClaimGroundReason } from './types';

export const GROUND_REASON_MAX_LENGTH = 500;

export interface ChosenGround {
  value: string;
  label: string;
}

/** The number the form gives a ground, as in "Serious rent arrears (ground 8)" or "(section 157)", upper case. */
export function groundNumber(label: string): string | undefined {
  const found = [...label.matchAll(/\((?:ground|section)\s+([0-9]+[A-Za-z]*)\)/gi)];
  if (found.length > 0) {
    return found[found.length - 1][1].toUpperCase();
  }
  return label.match(/^ground\s+([0-9]+[A-Za-z]*)\b/i)?.[1].toUpperCase();
}

export interface ReasonAssignment {
  /** The reason that will go to each chosen ground, by its value. */
  byGround: Record<string, string>;
  /** The reasons that will go to the case note: for a ground that was not chosen, or for none. */
  leftover: PaperClaimGroundReason[];
}

/**
 * Where the reasons read from the N119 will go, as pcs-api puts them: a reason goes to every chosen ground that has its
 * number; when none is for a chosen ground, all of them, joined by a blank line, go to the first chosen ground; whatever
 * is left is for the case note.
 */
export function assignReasons(
  reasons: readonly PaperClaimGroundReason[],
  chosen: readonly ChosenGround[]
): ReasonAssignment {
  const byGround: Record<string, string> = {};
  const used = new Set<PaperClaimGroundReason>();

  for (const ground of chosen) {
    const number = groundNumber(ground.label);
    const matching = number ? reasons.filter(reason => reason.ground?.toUpperCase() === number) : [];
    if (matching.length > 0) {
      byGround[ground.value] = matching.map(reason => reason.reason).join('\n\n');
      matching.forEach(reason => used.add(reason));
    }
  }

  if (used.size === 0 && reasons.length > 0 && chosen.length > 0) {
    byGround[chosen[0].value] = reasons.map(reason => reason.reason).join('\n\n');
    reasons.forEach(reason => used.add(reason));
  }

  return { byGround, leftover: reasons.filter(reason => !used.has(reason)) };
}

/** The reasons to send: one for each chosen ground that has text, by its number when it has one, and the leftover. */
export function reasonsToSend(
  chosen: readonly (ChosenGround & { text: string })[],
  leftover: readonly PaperClaimGroundReason[]
): PaperClaimGroundReason[] {
  const given = chosen
    .filter(ground => ground.text.trim())
    .map(ground => {
      const number = groundNumber(ground.label);
      return number ? { ground: number, reason: ground.text.trim() } : { reason: ground.text.trim() };
    });
  const once = given.filter(
    (reason, index) =>
      given.findIndex(other => other.ground === reason.ground && other.reason === reason.reason) === index
  );
  return [...once, ...leftover];
}
