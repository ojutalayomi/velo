/** Hands text to the "New post" composer, which is always mounted but lives outside the page that has the text. */
const EVENT = "velo:compose-prefill";

export function prefillComposer(text: string): void {
  window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: text }));
}

export function onComposerPrefill(handler: (text: string) => void): () => void {
  const listener = (event: Event) => handler((event as CustomEvent<string>).detail);
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
