import type { KeyboardEvent } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Para onde vai o Tab nas pontas; `null` deixa o navegador seguir. */
export function trapTarget(index: number, total: number, backwards: boolean): number | null {
  if (total === 0) return null;
  if (index < 0) return backwards ? total - 1 : 0;
  if (backwards && index === 0) return total - 1;
  if (!backwards && index === total - 1) return 0;
  return null;
}

/** Mantém o Tab dentro de um painel que cobre a tela. */
export function trapTab(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "Tab") return;
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (item) => item.offsetParent !== null,
  );
  const target = trapTarget(items.indexOf(document.activeElement as HTMLElement), items.length, event.shiftKey);
  if (target === null) return;
  event.preventDefault();
  items[target].focus();
}
