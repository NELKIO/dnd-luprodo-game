import { useId, useLayoutEffect, useRef } from 'react';
import './confirmAction.css';

export interface Confirmation {
  question: string;
  action: string;
  run(): void;
}

/** A separate native modal keeps the editor's existing dialog (and its draft) mounted underneath. */
export function ConfirmAction({ request, cancel, close }: { request: Confirmation; cancel: string; close(): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="confirm-action"
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <p id={title}>{request.question}</p>
      <footer>
        <button type="button" onClick={close}>
          {cancel}
        </button>
        <button
          type="button"
          onClick={() => {
            close();
            request.run();
          }}
        >
          {request.action}
        </button>
      </footer>
    </dialog>
  );
}
