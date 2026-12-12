import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAnimatedDialog } from "./use-animated-dialog";

function Modal({ finished }: { finished: () => void }) {
  const { dialog, close } = useAnimatedDialog();
  return (
    <dialog ref={dialog}>
      <button onClick={() => close(finished)}>Fechar</button>
    </dialog>
  );
}

beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("fechamento animado de dialog", () => {
  it("termina pelo fallback quando transitionend não ocorre", () => {
    vi.useFakeTimers();
    const finished = vi.fn();
    render(<Modal finished={finished} />);
    fireEvent.click(screen.getByText("Fechar"));
    expect(finished).not.toHaveBeenCalled();
    vi.advanceTimersByTime(429);
    expect(finished).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(finished).toHaveBeenCalledOnce();
  });

  it("fecha imediatamente com movimento reduzido", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const finished = vi.fn();
    render(<Modal finished={finished} />);
    fireEvent.click(screen.getByText("Fechar"));
    expect(finished).toHaveBeenCalledOnce();
  });

  it("descarta callback antigo no unmount e permite abrir nova instância", () => {
    vi.useFakeTimers();
    const finished = vi.fn();
    const view = render(<Modal finished={finished} />);
    fireEvent.click(screen.getByText("Fechar"));
    view.unmount();
    vi.advanceTimersByTime(500);
    expect(finished).not.toHaveBeenCalled();
    render(<Modal finished={finished} />);
    expect(screen.getByRole("dialog")).toHaveAttribute("open");
    fireEvent.click(screen.getByText("Fechar"));
    fireEvent.transitionEnd(document.querySelector("dialog")!, {
      propertyName: "opacity",
    });
    vi.advanceTimersByTime(500);
    expect(finished).toHaveBeenCalledOnce();
  });
});
