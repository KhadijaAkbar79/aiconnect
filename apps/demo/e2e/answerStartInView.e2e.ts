// A long answer in a live browser is read from its first line: while the turn fits in the log, the log follows the
// answer to its end, and once the answer grows past the log's height the log stops at the turn's start, so the
// question and the answer's opening lines stay in view (#1318). It holds for narrow and wide windows and for pieces
// of a few words or of many, since the log's own scroll to the start never counts as the visitor's. Scrolling to the
// end again follows the answer there, and an error under a long answer is scrolled into view.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { playGateway, signedIn, SITE_KEY } from './playedGateway.ts';
import type { PlayedAnswer } from './playedGateway.ts';

interface StreamWindow extends Window {
  __pushChunk?: (delta: string) => void;
  __finishStream?: () => void;
  __failStream?: () => void;
}

// A connected wallet whose chat answers with the chunks the test pushes, and fails when the test says so.
async function stubWallet(page: Page) {
  await page.addInitScript(() => {
    const win = window as StreamWindow;
    const wallet = {
      isAIWallet: true,
      host: 'extension',
      onLink: () => () => undefined,
      request: async (method: string, _params: unknown, onEvent?: (event: unknown) => void) => {
        if (method === 'status') {
          return { connected: true, providerName: 'Test AI', model: 'test-model' };
        }
        if (method !== 'chat') {
          return {};
        }
        onEvent?.({ kind: 'start', providerName: 'Test AI', model: 'test-model' });
        let text = '';
        await new Promise<void>((resolve, reject) => {
          win.__pushChunk = (delta: string) => {
            text += delta;
            onEvent?.({ kind: 'text', delta });
          };
          win.__finishStream = () => resolve();
          win.__failStream = () => reject(new Error('The provider stopped answering.'));
        });
        return { message: { role: 'assistant', content: text }, finishReason: 'stop', model: 'test-model' };
      },
    };
    Object.assign(window, { aiwallet: wallet });
  });
}

// The log's scroll position, its end and the start of its last turn, in pixels from the top of its content.
async function logPlace(page: Page) {
  return page.locator('.aic-log').evaluate((log) => {
    const turns = log.querySelectorAll('.aic-turn');
    const last = turns[turns.length - 1];
    const turnStart = last.getBoundingClientRect().top - log.getBoundingClientRect().top + log.scrollTop;
    return { top: log.scrollTop, end: log.scrollHeight - log.clientHeight, turnStart };
  });
}

// An answer of 420 words with a new paragraph after every 40, in pieces of the given number of words.
function answerPieces(wordsAPiece: number): string[] {
  const words = Array.from({ length: 420 }, (_, n) => `word${n}${(n + 1) % 40 === 0 ? '\n\n' : ' '}`);
  const pieces: string[] = [];
  for (let n = 0; n < words.length; n += wordsAPiece) {
    pieces.push(words.slice(n, n + wordsAPiece).join(''));
  }
  return pieces;
}

async function ask(page: Page, question = 'Which book should I read next?', module = 'inline') {
  await stubWallet(page);
  await page.goto(`/?module=${module}`);
  if (module === 'popup') {
    await page.locator('.aic-fab').click();
  }
  await page.getByRole('textbox', { name: 'Ask a question' }).fill(question);
  await page.getByRole('button', { name: 'Send' }).click();
  await page.waitForFunction(() => typeof (window as StreamWindow).__pushChunk === 'function');
}

async function stream(page: Page, wordsAPiece: number) {
  for (const piece of answerPieces(wordsAPiece)) {
    await page.evaluate((text) => (window as StreamWindow).__pushChunk?.(text), piece);
    // Two frames between pieces, so each piece renders and its scroll events fire before the next one.
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  }
  await expect(page.locator('.aic-log')).toContainText('word419');
}

// Whether the element is inside the visible part of the log. The page around an inline chat may scroll on its own,
// so the log's view is what tells what the visitor sees of the chat.
async function shownInLog(page: Page, selector: string) {
  return page.locator('.aic-log').evaluate((log, inner) => {
    const box = log.querySelector(inner)?.getBoundingClientRect();
    const view = log.getBoundingClientRect();
    return Boolean(box) && box!.top >= view.top - 1 && box!.bottom <= view.bottom + 1;
  }, selector);
}

async function expectAtTurnStart(page: Page) {
  const place = await logPlace(page);
  expect(place.end).toBeGreaterThan(place.turnStart);
  expect(Math.abs(place.top - place.turnStart)).toBeLessThanOrEqual(1);
  expect(await shownInLog(page, '.aic-turn:last-child .aic-question')).toBe(true);
}

const windows = [
  { width: 420, height: 700 },
  { width: 800, height: 700 },
  { width: 1200, height: 900 },
];

for (const size of windows) {
  for (const wordsAPiece of [1, 5, 20, 40, 80]) {
    test(`${size.width} by ${size.height}, ${wordsAPiece} words a piece: a long answer stops at its start`, async ({
      page,
    }) => {
      // Pieces of one word take 420 renders.
      test.setTimeout(120_000);
      await page.setViewportSize(size);
      await ask(page);
      await stream(page, wordsAPiece);
      await expectAtTurnStart(page);
      await page.evaluate(() => (window as StreamWindow).__finishStream?.());
      await expect(page.locator('.aic-log')).toHaveAttribute('aria-busy', 'false');
      await expectAtTurnStart(page);
    });
  }
}

test('a short answer is followed to its end, and scrolled to the end by the visitor, the log stays there', async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 700 });
  await ask(page);
  await page.evaluate(() => (window as StreamWindow).__pushChunk?.('A short first paragraph.\n\n'));
  await expect(page.locator('.aic-log')).toContainText('A short first paragraph.');
  let place = await logPlace(page);
  expect(place.top).toBeGreaterThanOrEqual(place.end - 1);

  await stream(page, 40);
  await page.evaluate(() => (window as StreamWindow).__finishStream?.());
  await expect(page.locator('.aic-log')).toHaveAttribute('aria-busy', 'false');
  await page.locator('.aic-log').evaluate((log) => {
    log.scrollTop = log.scrollHeight;
  });
  await page.waitForTimeout(100);
  place = await logPlace(page);
  expect(place.top).toBeGreaterThanOrEqual(place.end - 1);
});

test('an error under a long answer is scrolled into view', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 700 });
  await ask(page);
  await stream(page, 80);
  await expectAtTurnStart(page);
  await page.evaluate(() => (window as StreamWindow).__failStream?.());
  await expect(page.locator('.aic-error')).toBeVisible();
  expect(await shownInLog(page, '.aic-error')).toBe(true);
});

// Whether the first lines of the last answer show in the log: its start inside the log's view, with room for a few
// lines under it, or all of it while it is shorter.
async function answerStartShown(page: Page) {
  return page.locator('.aic-log').evaluate((log) => {
    const answer = log.querySelector('.aic-turn:last-child .aic-answer')?.getBoundingClientRect();
    const view = log.getBoundingClientRect();
    if (!answer) {
      return false;
    }
    return answer.top >= view.top - 1 && Math.min(answer.bottom, answer.top + 40) <= view.bottom + 1;
  });
}

// A mail of 160 words the visitor pasted with their question, taller than the log on its own.
const PASTED_MAIL = `Can you answer this mail for me? ${
  Array.from({ length: 160 }, (_, n) => `mailword${n}`).join(' ')}`;

for (const { module, width, height } of [
  { module: 'popup', width: 1366, height: 657 },
  { module: 'popup', width: 1536, height: 730 },
  { module: 'inline', width: 800, height: 700 },
]) {
  test(`${module} at ${width} by ${height}: under a pasted mail, the first lines of the answer show`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await ask(page, PASTED_MAIL, module);
    await expect(page.locator('.aic-thinking')).toBeVisible();
    expect(await shownInLog(page, '.aic-thinking')).toBe(true);

    await page.evaluate(() => (window as StreamWindow).__pushChunk?.('A short answer to the mail, of one line.'));
    await expect(page.locator('.aic-answer').last()).toContainText('one line');
    expect(await answerStartShown(page)).toBe(true);

    await stream(page, 20);
    expect(await answerStartShown(page)).toBe(true);
    await page.evaluate(() => (window as StreamWindow).__finishStream?.());
    await expect(page.locator('.aic-log')).toHaveAttribute('aria-busy', 'false');
    expect(await answerStartShown(page)).toBe(true);
  });
}

// The played model of the bookshop, which searches the catalog the given number of times, then orders a book.
function searchesThenOrders(searches: number): Record<string, PlayedAnswer> {
  const answers: Record<string, PlayedAnswer> = {};
  const search = (n: number): PlayedAnswer => (
    { calls: [{ id: `s${n}`, name: 'search_books', arguments: { mood: n % 2 ? 'calm' : 'adventurous' } }] });
  const order: PlayedAnswer = { calls: [{ id: 'o1', name: 'place_order', arguments: { title: 'Piranesi' } }] };
  answers['Find me a calm novel and order the best one'] = searches > 0 ? search(1) : order;
  for (let n = 1; n <= searches; n += 1) {
    answers[`tool:s${n}`] = n < searches ? search(n + 1) : order;
  }
  answers['tool:o1'] = 'Your order of Piranesi is placed.';
  return answers;
}

for (const searches of [1, 2]) {
  test(`popup at 1366 by 657: the Approve button of an order after ${searches} search(es) is in view`, async ({
    page, context,
  }) => {
    const answers = searchesThenOrders(searches);
    await playGateway(context, { active: true, script: (request) => {
      const last = request.messages.at(-1)!;
      const key = last.role === 'tool' ? `tool:${last.tool_call_id}` : String(last.content);
      return answers[key] ?? `No answer played for ${key}.`;
    } });
    await signedIn(page);
    await page.setViewportSize({ width: 1366, height: 657 });
    await page.goto(`/?module=popup&approval=ask&siteKey=${SITE_KEY}`);
    await page.locator('.aic-fab').click();
    await page.getByRole('textbox', { name: 'Ask a question' }).fill('Find me a calm novel and order the best one');
    await page.keyboard.press('Enter');
    const approve = page.locator('.aic-approval[data-state="pending"]').getByRole('button', { name: 'Approve',
      exact: true });
    await expect(approve).toBeEnabled();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await shownInLog(page, '.aic-approval[data-state="pending"] .aic-approval-actions')).toBe(true);
    await approve.click();
    await expect(page.locator('.aic-answer').last()).toHaveText('Your order of Piranesi is placed.');
  });
}

