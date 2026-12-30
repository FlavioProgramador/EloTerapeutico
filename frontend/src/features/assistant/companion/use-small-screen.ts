import { useSyncExternalStore } from "react";

/** Abaixo do `sm` do Tailwind, o mini chat cobre a tela. */
export const SMALL_SCREEN = "(max-width: 639px)";

function subscribe(onChange: () => void) {
  const query = window.matchMedia(SMALL_SCREEN);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export function useSmallScreen() {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(SMALL_SCREEN).matches,
    () => false,
  );
}
