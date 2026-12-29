// Follows the answer down while it is written and the visitor stays at the bottom of the conversation, and lets them
// scroll up. An answer that would push its question out of view stops the log where the question and the answer's
// first lines show, so a long answer is read from its first line (answerFollow.ts, #1318). Once the answer ended,
// the site's cards, the free answers left or the invitation come under it. The view then stays with the words the
// visitor reads, and moves only as far as the top of what came, so they see it is there. An empty conversation stays
// at its top, where its heading is.
//
// Setting scrollTop fires a scroll event of its own, which must not count as the visitor's: the stop lands less than
// FOLLOW_DISTANCE from the end when the answer is only a little taller than the log, and read as the visitor's scroll
// it would follow the next words to the end again. So the log remembers where it put itself, and a scroll event that
// finds it there changes nothing.
//
// After the stop, two things under it still come into view, as they do for a visitor at the bottom: an error, with
// its Try again, takes the log to its end; and the buttons of a call that waits for the visitor's approval, drawn
// above the answer's words, are brought up to the log's bottom, unless the visitor scrolled the log themselves.

import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { followStep } from './answerFollow.ts';
import type { TurnPlace } from './answerFollow.ts';
import type { ModuleChat } from './useModuleChat.ts';

// How close to the bottom, in pixels, the visitor counts as following the answer.
const FOLLOW_DISTANCE = 56;
// How much of what comes under an ended answer shows, in pixels.
const PEEK = 96;
// The parts of a turn that belong to its question; the answer starts at the first other part.
const QUESTION_PARTS = '.aic-question, .aic-question-chips, .aic-unread';

// Moves the log so the end of the last answer keeps PEEK pixels under it, and never up.
function showEndOfAnswer(log: HTMLElement): void {
  const answer = [...log.querySelectorAll('.aic-turn:last-child > .aic-answer')].at(-1);
  if (!answer) {
    log.scrollTop = log.scrollHeight;
    return;
  }
  const below = answer.getBoundingClientRect().bottom + PEEK - log.getBoundingClientRect().bottom;
  if (below > 0) {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    log.scrollBy({ top: below, behavior: still ? 'auto' : 'smooth' });
  }
}

// Where the log's last turn and its answer start, in pixels from the top of the log's content.
function lastTurn(log: HTMLElement): TurnPlace {
  const turns = log.querySelectorAll<HTMLElement>('.aic-turn');
  const turn = turns.item(turns.length - 1);
  if (!turn) {
    return { start: log.scrollHeight, answer: null };
  }
  const offset = log.scrollTop - log.getBoundingClientRect().top;
  const answer = [...turn.children].find((part) => !part.matches(QUESTION_PARTS));
  return {
    start: turn.getBoundingClientRect().top + offset,
    answer: answer ? answer.getBoundingClientRect().top + offset : null,
  };
}

// How far, in pixels, the buttons of a call that waits for the visitor's approval in the last turn are below the
// log's view, or 0 when there are none or they show.
function approvalBelow(log: HTMLElement): number {
  const actions = log.querySelector('.aic-turn:last-child .aic-approval[data-state="pending"] .aic-approval-actions');
  if (!actions) {
    return 0;
  }
  return Math.max(0, actions.getBoundingClientRect().bottom - log.getBoundingClientRect().bottom);
}

// What the log knows of its following for the latest turn.
interface Follow {
  // Whether the log follows the answer down.
  following: boolean;
  // Whether the log stopped for the latest turn, and whether it still stands where it stopped, untouched by the
  // visitor.
  stopped: boolean;
  held: boolean;
  // Where the log last put itself, so its own scroll event is told from the visitor's.
  placed: number | null;
  // Whether the next draw goes to the end of the conversation, as after a question or on a conversation taken back.
  toEnd: boolean;
  wasBusy: boolean;
}

function place(follow: Follow, log: HTMLElement, top: number): void {
  log.scrollTop = top;
  follow.placed = log.scrollTop;
}

// Moves the log after a draw of the conversation.
function draw(follow: Follow, log: HTMLElement, busy: boolean, ended: boolean): void {
  if (follow.following) {
    if (busy) {
      const step = followStep(log, lastTurn(log), follow.stopped);
      if (step.stops) {
        Object.assign(follow, { following: false, stopped: true, held: true });
      }
      place(follow, log, step.top);
    } else if (follow.toEnd) {
      place(follow, log, log.scrollHeight - log.clientHeight);
    } else if (ended) {
      showEndOfAnswer(log);
    }
    follow.toEnd = false;
  }
  // The card may come in the very draw that stopped the log, and no draw follows while it waits for the visitor.
  const below = follow.held ? approvalBelow(log) : 0;
  if (below > 0) {
    place(follow, log, log.scrollTop + below);
  }
}

export function useFollowAnswer(logRef: RefObject<HTMLDivElement | null>, chat: ModuleChat): () => void {
  const follow = useRef<Follow>({
    following: true, stopped: false, held: false, placed: null, toEnd: true, wasBusy: false,
  });
  const { busy, error } = chat;
  const asked = chat.turns.length + (chat.pendingQuestion ? 1 : 0);
  useEffect(() => {
    Object.assign(follow.current, { following: true, toEnd: true, stopped: false, held: false });
  }, [asked]);
  useEffect(() => {
    const log = logRef.current;
    const ended = follow.current.wasBusy && !busy;
    follow.current.wasBusy = busy;
    if (log && asked > 0) {
      draw(follow.current, log, busy, ended);
    }
  });
  useEffect(() => {
    const log = logRef.current;
    if (log && error) {
      Object.assign(follow.current, { following: true, held: false });
      place(follow.current, log, log.scrollHeight - log.clientHeight);
    }
  }, [logRef, error]);
  return () => {
    const log = logRef.current;
    if (!log || (follow.current.placed !== null && Math.abs(log.scrollTop - follow.current.placed) < 1)) {
      return;
    }
    follow.current.placed = null;
    follow.current.held = false;
    follow.current.following = log.scrollHeight - log.scrollTop - log.clientHeight < FOLLOW_DISTANCE;
  };
}
