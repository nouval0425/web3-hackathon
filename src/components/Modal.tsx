"use client";

import { useEffect, useId, useRef, type MouseEvent, type ReactNode } from "react";

type ModalProps = {
  title: string;
  close: () => void;
  children: ReactNode;
};

export function Modal({ title, close, children }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = ref.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
    return () => {
      dialog?.close();
      opener?.focus();
    };
  }, []);

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === ref.current) {
      close();
    }
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClick={handleBackdropClick}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      className="fixed inset-0 m-auto max-h-[86dvh] w-[min(760px,calc(100%-24px))] overflow-y-auto rounded-2xl border-[1.4px] border-sg-control bg-sg-canvas p-5 text-sg-primary shadow-2xl sm:p-7"
    >
      <header className="mb-5 flex items-center justify-between gap-3 border-b border-sg-divider pb-3.5">
        <h2
          id={titleId}
          className="font-tight text-2xl font-medium leading-tight tracking-[-0.028em] text-sg-primary sm:text-[28px]"
        >
          {title}
        </h2>
        <button type="button" onClick={close} className="sg-btn-outline min-w-[44px]">
          Close
        </button>
      </header>
      <div className="space-y-4">{children}</div>
    </dialog>
  );
}
