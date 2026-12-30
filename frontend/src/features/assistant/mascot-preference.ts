import { useSyncExternalStore } from "react";

/** Mostrar ou esconder o mascote é gosto de cada pessoa e vale só neste navegador. */
const KEY = "elo:lia-mascote";
const EVENT = "elo:lia-mascote";

export function readMascotVisible(): boolean {
  try {
    return window.localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setMascotVisible(visible: boolean) {
  try {
    if (visible) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, "off");
  } catch {
    // Sem armazenamento (navegação privada, por exemplo), o mascote continua visível.
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** No servidor começa escondido: a escolha só é conhecida no navegador. */
export function useMascotVisible() {
  return useSyncExternalStore(subscribe, readMascotVisible, () => false);
}
