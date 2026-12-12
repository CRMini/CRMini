import { useEffect, useRef } from "react";

const EXIT_TIMEOUT_MS = 430;

export function useAnimatedDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  const closing = useRef(false);
  const finish = useRef<(() => void) | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const trigger = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => {
      if (timeout.current) clearTimeout(timeout.current);
      finish.current = null;
      trigger?.focus();
    };
  }, []);

  function close(callback: () => void) {
    const element = dialog.current;
    if (!element || closing.current) return;
    closing.current = true;
    finish.current = callback;
    const complete = () => {
      if (timeout.current) clearTimeout(timeout.current);
      timeout.current = null;
      element.removeEventListener("transitionend", onTransitionEnd);
      const done = finish.current;
      finish.current = null;
      done?.();
    };
    const onTransitionEnd = (event: TransitionEvent) => {
      if (event.target === element && event.propertyName === "opacity")
        complete();
    };
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      element.close?.();
      complete();
      return;
    }
    element.addEventListener("transitionend", onTransitionEnd);
    // The timeout also covers browsers without discrete transitions and interrupted transitions.
    timeout.current = setTimeout(complete, EXIT_TIMEOUT_MS);
    if (typeof element.close === "function") element.close();
    else element.removeAttribute("open");
  }

  return { dialog, close };
}
