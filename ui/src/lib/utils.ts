import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** Attach to the first line of a result: on a phone it would otherwise land below the fold and look like nothing happened. */
export function showResult(el: HTMLElement | null) {
  el?.scrollIntoView({ block: 'nearest' });
}
