import { InformationCircleIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { ReactNode, useEffect, useRef, useState } from 'react';

interface Props {
  label: string;
  closeLabel?: string;
  /** Optional custom width/alignment classes for larger reference tables. */
  panelClassName?: string;
  children: ReactNode;
}

export default function InfoBubble({ label, closeLabel = 'Close help', panelClassName, children }: Props) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const handleClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  return (
    <div className="relative inline-flex items-center">
      <button
        type="button"
        ref={buttonRef}
        className="ml-2 inline-flex items-center rounded-full border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? `${label.replace(/\s+/g, '-').toLowerCase()}-help` : undefined}
      >
        <InformationCircleIcon className="h-4 w-4" aria-hidden />
        <span className="ml-1">(?)</span>
      </button>
      {open && (
        <div
          ref={panelRef}
          role="dialog"
          id={`${label.replace(/\s+/g, '-').toLowerCase()}-help`}
          aria-label={label}
          className={`absolute right-0 top-full z-30 mt-2 rounded-xl border border-slate-200 bg-white p-4 text-sm leading-6 text-slate-700 shadow-xl ${
            panelClassName ?? 'w-80 max-w-xs'
          }`}
        >
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1 whitespace-pre-line">{children}</div>
            <button type="button" className="shrink-0 rounded-md p-1 text-slate-500 transition hover:bg-slate-100 hover:text-slate-700" onClick={() => setOpen(false)} aria-label={closeLabel}>
              <XMarkIcon className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
