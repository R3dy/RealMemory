import { mayAdvise, mayComplain } from "../errors";
import { redactLog } from "../redact";

/**
 * Shorten and mask what an action printed. A failure keeps its beginning and
 * end. A success only keeps lines shaped like a complaint, and any suggestion
 * right below one, so ordinary output never leaves the sense.
 */
export function keepOutput(output: string, failed: boolean): string {
  if (failed) {
    return redactLog(output.length < 6000 ? output : `${output.slice(0, 3000)}\n${output.slice(-3000)}`);
  }
  const lines: string[] = [];
  let last = -10;
  output.split("\n").forEach((l, i) => {
    if (mayComplain(l)) {
      lines.push(l.trim().slice(0, 300));
      last = i;
    } else if (i - last <= 4 && (mayAdvise(l) || lines[lines.length - 1]?.endsWith(":"))) lines.push(l.trim().slice(0, 300));
  });
  const kept = lines.length > 16 ? [...lines.slice(0, 8), ...lines.slice(-8)] : lines;
  return kept.length ? redactLog(kept.join("\n")) : "";
}

/** Just why a tool said no: its first lines, masked. */
export function keepReason(text: string): string {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  return redactLog(lines.slice(0, 3).map((l) => l.slice(0, 300)).join("\n"));
}

/** Commands are masked and capped; very long ones are mostly inline files. */
export function keepCommand(command: string): string {
  return redactLog(command.length < 8000 ? command : command.slice(0, 8000));
}

/** Some logs write a folder as a `file://` address. */
export function asPath(folder: string): string {
  if (!folder.startsWith("file://")) return folder;
  try {
    return decodeURIComponent(new URL(folder).pathname);
  } catch {
    return folder.slice("file://".length);
  }
}

export function asText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((c) => (c && typeof c === "object" && typeof (c as { text?: unknown }).text === "string" ? (c as { text: string }).text : ""))
    .join(" ");
}
