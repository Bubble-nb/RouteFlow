import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { useFocusTrap } from "../../lib/useFocusTrap";
import { useHardwareBack } from "../../lib/useHardwareBack";
import "./confirm.css";

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

interface PendingConfirm {
  options: ConfirmOptions;
  resolve: (value: boolean) => void;
}

const ConfirmContext = createContext<ConfirmFn | null>(null);

/**
 * App-wide replacement for window.confirm(). It renders one centered iOS-style
 * alert, keeps focus inside it, and resolves the caller's promise after the
 * exit animation. No browser confirm/prompt UI is used.
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const [closing, setClosing] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);

  const finish = useCallback(
    (value: boolean) => {
      if (!pending || closing) return;
      setClosing(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setPending(null);
        setClosing(false);
        pending.resolve(value);
      }, 220);
    },
    [pending, closing],
  );

  const ask = useCallback<ConfirmFn>(
    (options) =>
      new Promise((resolve) => {
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        setClosing(false);
        setPending((current) => {
          current?.resolve(false);
          return { options, resolve };
        });
      }),
    [],
  );

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      setPending((current) => {
        current?.resolve(false);
        return null;
      });
    };
  }, []);

  useEffect(() => {
    if (!pending) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [pending]);

  useHardwareBack(Boolean(pending), () => finish(false), 500);
  useFocusTrap(Boolean(pending), cardRef, {
    onEscape: () => finish(false),
    // Keep the initial focus on the dialog itself so touch users do not see a
    // keyboard focus ring on one of the actions. Tab enters the buttons.
    initialFocus: cardRef,
  });

  const titleId = "rf-alert-title";
  const messageId = "rf-alert-message";

  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      {pending &&
        createPortal(
          <div className={`rf-alert ${closing ? "is-closing" : ""}`}>
            <button
              type="button"
              className="rf-alert__scrim"
              onClick={() => finish(false)}
              aria-label={pending.options.cancelLabel ?? "取消"}
            />
            <div
              ref={cardRef}
              className="rf-alert__card"
              role="alertdialog"
              aria-modal="true"
              aria-labelledby={titleId}
              aria-describedby={pending.options.message ? messageId : undefined}
              tabIndex={-1}
            >
              <div className="rf-alert__body">
                <h2 id={titleId}>{pending.options.title}</h2>
                {pending.options.message && (
                  <p id={messageId}>{pending.options.message}</p>
                )}
              </div>
              <div className="rf-alert__actions">
                <button
                  type="button"
                  className="rf-alert__cancel"
                  onClick={() => finish(false)}
                >
                  {pending.options.cancelLabel ?? "取消"}
                </button>
                <button
                  type="button"
                  className={`rf-alert__approve ${
                    pending.options.destructive ? "is-destructive" : ""
                  }`}
                  onClick={() => finish(true)}
                >
                  {pending.options.confirmLabel ?? "确定"}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const context = useContext(ConfirmContext);
  if (!context) {
    throw new Error("useConfirm must be used inside ConfirmProvider");
  }
  return context;
}
