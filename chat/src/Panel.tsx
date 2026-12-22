import { type ReactNode, useEffect, useRef } from "react";

interface Props { open: boolean; onClose: () => void; label: string; side: "bottom" | "start"; children: ReactNode }

/** A sheet from the bottom or a drawer from the side. The browser's own dialog
 *  keeps focus inside, closes on Esc and returns focus to the button. */
export function Panel({ open, onClose, label, side, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const startY = useRef<number | null>(null);
  useEffect(() => {
    if (open) ref.current?.showModal();
    else ref.current?.close();
  }, [open]);

  return (
    <dialog ref={ref} aria-label={label} onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} className={`panel panel-${side}`}>
      {open && side === "bottom" && (
        <div className="touch-none pt-3 pb-2 sm:hidden"
          onPointerDown={(e) => { startY.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerUp={(e) => { if (startY.current !== null && e.clientY - startY.current > 40) onClose(); startY.current = null; }}>
          <div className="mx-auto h-1 w-14 rounded-full bg-field" />
        </div>
      )}
      {open && children}
    </dialog>
  );
}
