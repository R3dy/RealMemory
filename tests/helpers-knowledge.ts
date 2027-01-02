/**
 * A stand-in for the processing model, for tests that need the brain to work
 * something out. By default it connects every memory it is shown, takes the
 * cause from the first one, and stands by it when asked to refute it.
 */
type Reply = (ids: string[], prompt: string) => unknown;

export const MODEL = { provider: "openai", model: "m", apiKey: "k", apiUrl: "http://model.test/v1/chat/completions" } as const;
export const YES = { backed: true, connects: true, current: true, lasting: true };

/** The memories in a prompt, in order, with their text. */
export function notesIn(prompt: string): Array<{ id: string; text: string }> {
  return [...prompt.matchAll(/^- \[([0-9A-Z]{26})\] \(\d{4}-\d\d-\d\d\) (.*)$/gm)].map((m) => ({ id: m[1], text: m[2].replace(/^Went wrong in several sessions: /, "") }));
}

/** An answer that connects `ids`, with the cause in the first one's own words. */
export function connects(prompt: string, ids?: string[], more: Record<string, unknown> = {}): Record<string, unknown> {
  const notes = notesIn(prompt).filter((n) => !ids || ids.includes(n.id));
  return {
    title: "One thing is behind it",
    knowledge: "One thing is behind it. That is why it goes wrong in several places. Taking it away ends it.",
    explains: notes.map((n) => ({ id: n.id, what: `it happened in ${n.id.slice(-4)}` })),
    cause: { id: notes[0]?.id, quote: notes[0]?.text },
    ...more,
  };
}

export const isCheck = (prompt: string) => prompt.includes("Try to refute it");

/** Answer as the model would until `restore` is called. `asked` holds every prompt. */
export function fakeModel(reply: Reply = (_ids, prompt) => connects(prompt), check: (prompt: string) => unknown = () => YES): { asked: string[]; looks: () => number; restore: () => void } {
  const real = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = (async (url: unknown, init?: { body?: string }) => {
    if (!String(url).startsWith("http://model.test/")) return real(url as never, init as never);
    const prompt = JSON.parse(init!.body!).messages.at(-1).content as string;
    asked.push(prompt);
    const answer = isCheck(prompt) ? check(prompt) : reply(notesIn(prompt).map((n) => n.id), prompt);
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  return { asked, looks: () => asked.filter((p) => !isCheck(p)).length, restore: () => (globalThis.fetch = real) };
}
