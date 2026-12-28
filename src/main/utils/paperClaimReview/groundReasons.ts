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

/** A reason for a ground, written for the case note: "Ground 14: ..." when the ground has a number, else its label. */
export function reasonForNote(label: string, reason: string): string {
  const number = groundNumber(label);
  return `${number ? `Ground ${number}` : label}: ${reason}`;
}

/** A reason with the "Ground 14: " that says which ground it was written for taken off, to put in a ground's own box. */
export function withoutGroundPrefix(text: string): string {
  return text.replace(/^Ground\s+\S+:\s+/, '');
}

/** Text added to what a box already says, as a new paragraph. */
export function addedTo(existing: string, text: string): string {
  return existing.trim() ? `${existing.trim()}\n\n${text}` : text;
}

/** A reason the caseworker has left for the case note, and the ground they chose to move it to, if they did. */
export interface LeftoverReason {
  text: string;
  /** The value of a chosen ground to move it to, or '' to keep it for the case note. */
  for: string;
}

export interface ReasonsForm {
  /** What is in the box of each ground, by the ground's value. */
  groundReasons: Record<string, string>;
  /** Whether the reasons on the page were keyed to the grounds already, so that the form is what counts. */
  reasonsKeyed: boolean;
  unassignedReasons: LeftoverReason[];
}

export interface ReasonState {
  /** The reason in the box of each chosen ground, by value. */
  byGround: Record<string, string>;
  /** The reasons that are for none of the chosen grounds. */
  leftover: string[];
}

export interface ReasonSource {
  groundReasons?: readonly PaperClaimGroundReason[];
  unassignedReasons?: readonly string[];
}

/**
 * Keys the reasons read from the N119 to the chosen grounds, once: a reason already keyed by a ground's value goes to that
 * ground; one keyed by the number the form gives goes to every chosen ground with that number; when none is for a chosen
 * ground, all of them, joined by a blank line, go to the first. What is left, and the unassigned reasons, are left over.
 */
export function keyReasons(
  read: ReasonSource,
  chosen: readonly ChosenGround[],
  set: readonly ChosenGround[]
): ReasonState {
  const byGround: Record<string, string> = {};
  const leftover: string[] = [];
  const setValues = new Set(set.map(ground => ground.value));
  const chosenValues = new Set(chosen.map(ground => ground.value));
  const add = (value: string, reason: string): void => {
    byGround[value] = addedTo(byGround[value] ?? '', reason);
  };

  const unkeyed: PaperClaimGroundReason[] = [];
  for (const entry of read.groundReasons ?? []) {
    if (entry.ground && setValues.has(entry.ground)) {
      if (chosenValues.has(entry.ground)) {
        add(entry.ground, entry.reason);
      } else {
        leftover.push(reasonForNote(set.find(ground => ground.value === entry.ground)!.label, entry.reason));
      }
    } else {
      unkeyed.push(entry);
    }
  }

  const used = new Set<PaperClaimGroundReason>();
  for (const ground of chosen) {
    const number = groundNumber(ground.label);
    for (const entry of unkeyed) {
      if (number && entry.ground?.toUpperCase() === number) {
        add(ground.value, entry.reason);
        used.add(entry);
      }
    }
  }
  if (used.size === 0 && unkeyed.length > 0 && chosen.length > 0) {
    add(chosen[0].value, unkeyed.map(entry => entry.reason).join('\n\n'));
    unkeyed.forEach(entry => used.add(entry));
  }
  for (const entry of unkeyed) {
    if (!used.has(entry)) {
      leftover.push(entry.ground ? `Ground ${entry.ground}: ${entry.reason}` : entry.reason);
    }
  }
  leftover.push(...(read.unassignedReasons ?? []));
  return { byGround, leftover };
}

/**
 * The reasons as they stand: the form's once the page has keyed them, with a reason left in the box of a ground that is no
 * longer chosen moved to the leftovers and a leftover the caseworker chose a ground for added to that ground's box; before
 * that, the reasons read from the scan, keyed to the chosen grounds.
 */
export function reasonState(
  form: ReasonsForm,
  read: ReasonSource,
  chosen: readonly ChosenGround[],
  set: readonly ChosenGround[]
): ReasonState {
  if (!form.reasonsKeyed) {
    return keyReasons(read, chosen, set);
  }
  const byGround: Record<string, string> = {};
  const leftover: string[] = [];
  const chosenValues = new Set(chosen.map(ground => ground.value));
  for (const ground of chosen) {
    byGround[ground.value] = form.groundReasons[ground.value] ?? '';
  }
  for (const [value, text] of Object.entries(form.groundReasons)) {
    if (!chosenValues.has(value) && text.trim()) {
      const label = set.find(ground => ground.value === value)?.label ?? value;
      leftover.push(reasonForNote(label, text.trim()));
    }
  }
  for (const reason of form.unassignedReasons) {
    if (reason.for && chosenValues.has(reason.for)) {
      byGround[reason.for] = addedTo(byGround[reason.for] ?? '', withoutGroundPrefix(reason.text));
    } else if (reason.text.trim()) {
      leftover.push(reason.text.trim());
    }
  }
  return { byGround, leftover };
}

/** The grounds that share the number the form gives them, as a secure tenancy's two "ground 1" options. */
export function groundsSharingANumber(chosen: readonly ChosenGround[]): ChosenGround[][] {
  const byNumber = new Map<string, ChosenGround[]>();
  for (const ground of chosen) {
    const number = groundNumber(ground.label);
    if (number) {
      byNumber.set(number, [...(byNumber.get(number) ?? []), ground]);
    }
  }
  return [...byNumber.values()].filter(grounds => grounds.length > 1);
}
