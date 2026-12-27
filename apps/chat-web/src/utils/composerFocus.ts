/**
 * Lets code outside the chat area (the "Reply" button of a push) focus the
 * message composer, which may only mount once the conversation has opened.
 */
const COMPOSER_FOCUS_EVENT = 'rf:focus-composer';
const PENDING_MS = 5000;

let requestedAt = 0;

export function requestComposerFocus(): void {
  requestedAt = Date.now();
  window.dispatchEvent(new Event(COMPOSER_FOCUS_EVENT));
}

/** Runs `focus` for a request that is still waiting and for every later one. */
export function onComposerFocusRequest(focus: () => void): () => void {
  if (Date.now() - requestedAt < PENDING_MS) {
    focus();
  }
  window.addEventListener(COMPOSER_FOCUS_EVENT, focus);
  return () => window.removeEventListener(COMPOSER_FOCUS_EVENT, focus);
}
