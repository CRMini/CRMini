import { useEffect, useRef } from "react";

const EXIT_TIMEOUT_MS = 430;

export function useAnimatedDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  const closing = useRef(false);
  const finish = useRef<(() => void) | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const transitionListener = useRef<((event: TransitionEvent) => void) | null>(
    null,
  );

  useEffect(() => {
    const trigger = document.activeElement as HTMLElement | null;
    const element = dialog.current;
    element?.showModal();
    return () => {
      if (timeout.current) clearTimeout(timeout.current);
      if (transitionListener.current)
        element?.removeEventListener(
          "transitionend",
          transitionListener.current,
        );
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
      transitionListener.current = null;
      if (element.open) {
        if (typeof element.close === "function") element.close();
        else element.removeAttribute("open");
      }
      const done = finish.current;
      finish.current = null;
      done?.();
    };
    const onTransitionEnd = (event: TransitionEvent) => {
      if (event.target === element && event.propertyName === "opacity")
        complete();
    };
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      complete();
      return;
    }
    element.dataset.closing = "";
    transitionListener.current = onTransitionEnd;
    element.addEventListener("transitionend", onTransitionEnd);
    // The timeout covers browsers without transitions and interrupted transitions.
    timeout.current = setTimeout(complete, EXIT_TIMEOUT_MS);
  }

  return { dialog, close };
}
