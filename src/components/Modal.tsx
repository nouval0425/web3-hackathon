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
      className="fixed inset-0 m-auto max-h-[85dvh] w-[min(740px,calc(100%-24px))] overflow-y-auto rounded-md border border-sg-control bg-sg-surface p-5 text-sg-primary sm:p-6"
    >
      <header className="mb-5 flex items-center justify-between gap-3 border-b border-sg-divider pb-3">
        <h2
          id={titleId}
          className="font-serif text-2xl font-normal leading-tight tracking-[-0.03em] text-sg-primary"
        >
          {title}
        </h2>
        <button type="button" onClick={close} className="sg-btn min-w-[44px]">
          Close
        </button>
      </header>
      <div className="space-y-4">{children}</div>
    </dialog>
  );
}
