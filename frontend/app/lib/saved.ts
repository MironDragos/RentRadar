"use client";
/** Saved listing ids, kept in this browser only. */
import { useSyncExternalStore } from "react";
import { swapSaved } from "./savedIds";

const KEY = "rr:saved";
const EVENT = "rr:saved-change";
const MAX = 200;
const EMPTY: number[] = [];

let cache: { raw: string | null; ids: number[] } = { raw: null, ids: EMPTY };

function read(): number[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    return EMPTY;
  }
  if (raw === cache.raw) return cache.ids;
  let ids: number[] = EMPTY;
  try {
    const parsed = JSON.parse(raw ?? "[]");
    if (Array.isArray(parsed)) ids = parsed.filter((x) => Number.isInteger(x) && x > 0).slice(0, MAX);
  } catch {
    ids = EMPTY;
  }
  cache = { raw, ids };
  return ids;
}

function write(ids: number[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(ids.slice(0, MAX)));
  } catch {
    /* storage blocked: saving just doesn't persist */
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function useSaved(): number[] {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

export function toggleSaved(id: number) {
  const ids = read();
  write(ids.includes(id) ? ids.filter((x) => x !== id) : [id, ...ids]);
}

/** Replaces saved reposts by their apartment in one write. */
export function replaceSaved(redirects: Map<number, number>) {
  if (redirects.size) write(swapSaved(read(), redirects));
}

export function removeSaved(id: number) {
  write(read().filter((x) => x !== id));
}

/** The saved ids right now, outside React. */
export const savedNow = () => read();

/** Adds ids after the ones already saved here. */
export function addSaved(ids: number[]) {
  if (ids.length) write([...new Set([...read(), ...ids])]);
}
