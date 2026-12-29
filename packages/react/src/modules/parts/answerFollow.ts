// Where the conversation's log scrolls while it follows the latest answer. The log follows the answer to its end
// while all of the latest turn fits in the log, so the visitor sees each line as it arrives. Once following further
// would push the question out of view above, the log stops and follows no further: the visitor reads the answer from
// its first line, as a reader of a long reply does, and scrolls down at their own pace (#1318). Reaching the end of
// the log again by scrolling follows the answer to its end from there, since the log stopped once for this turn.
//
// The stop shows the answer's first lines, not only the question: a question taller than the log, such as a pasted
// mail, would fill the log on its own at the turn's start, and the visitor would see nothing of the answer. So the
// log stops at the turn's start when the first lines of the answer fit under it, and lower otherwise, with the first
// lines at the log's bottom. Until the answer has its first lines, the log follows its end, where "thinking" shows.

// How much of the answer's start shows at the stop, in pixels: its first lines.
export const FIRST_LINES = 96;

export interface LogSize {
  // The height of everything in the log and of its visible part, in pixels.
  scrollHeight: number;
  clientHeight: number;
}

export interface TurnPlace {
  // The start of the latest turn, its question, in pixels from the top of the log's content.
  start: number;
  // The start of the latest turn's answer, in the same pixels, or null while the turn has no answer yet.
  answer: number | null;
}

export interface FollowStep {
  // The log's new scrollTop.
  top: number;
  // Whether the log stops following, since going further would take the question out of view.
  stops: boolean;
}

/**
 * The scroll position of a log that follows the latest turn. `stopped` tells whether the log already stopped once
 * for this turn.
 */
export function followStep(log: LogSize, turn: TurnPlace, stopped: boolean): FollowStep {
  const end = Math.max(0, log.scrollHeight - log.clientHeight);
  if (stopped || turn.answer === null) {
    return { top: end, stops: false };
  }
  const stop = Math.max(0, turn.start, turn.answer + FIRST_LINES - log.clientHeight);
  if (stop < end) {
    return { top: stop, stops: true };
  }
  return { top: end, stops: false };
}
