import * as Popover from '@radix-ui/react-popover';
import { type ReactNode, useId, useState } from 'react';
import { createPortal } from 'react-dom';

export interface HintProps {
  /** What the page shows, such as a term or a dash. */
  readonly children: ReactNode;
  /** The popover's bold first words, such as "CTL". */
  readonly title: string;
  /** Shown after the title, such as an abbreviation's expansion. */
  readonly titleNote?: string | undefined;
  /** The one-sentence explanation. */
  readonly body: string;
  /** A sentence about this use, shown after the body. */
  readonly detail?: string | undefined;
  /** The button's accessible name, when its text alone (such as a dash) would not say what it is. */
  readonly ariaLabel?: string | undefined;
}

/**
 * A short explanation of something on the page (a `Term`, a withheld value, a band of a chart's key). It
 * is a button with a dotted underline that opens a small popover on hover, focus and tap, and closes on
 * Escape, on blur and on a tap outside. Screen readers hear the explanation as the button's description
 * without opening it.
 */
export function Hint({ children, title, titleNote, body, detail, ariaLabel }: HintProps) {
  const [open, setOpen] = useState(false);
  const descriptionId = useId();
  const description = [`${title}${titleNote ? `, ${titleNote}` : ''}: ${body}`, detail]
    .filter(Boolean)
    .join(' ');

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Anchor asChild>
        <button
          type="button"
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-describedby={descriptionId}
          onPointerEnter={(event) => {
            if (event.pointerType === 'mouse') setOpen(true);
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === 'mouse') setOpen(false);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          // A tap opens it; a tap outside, Escape or blur closes it. Toggling here would close it again
          // straight after the focus that the same tap caused.
          onClick={() => setOpen(true)}
          className="cursor-help underline decoration-dotted decoration-slate-400 underline-offset-4 focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:decoration-slate-500"
        >
          {children}
        </button>
      </Popover.Anchor>
      {/* Out in the body, so the explanation never joins the surrounding text (a readout's copy or
          textContent) while still describing the button. */}
      {createPortal(
        <span id={descriptionId} hidden>
          {description}
        </span>,
        document.body,
      )}
      <Popover.Portal>
        <Popover.Content
          role="tooltip"
          side="top"
          sideOffset={6}
          collisionPadding={16}
          // Focus stays on the button, so moving it into the popover cannot blur and close it.
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          className="z-50 max-w-xs rounded-md border border-slate-200 bg-white px-3 py-2 text-left text-sm font-normal normal-case tracking-normal text-slate-700 shadow-lg dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            {title}
            {titleNote && <span className="font-normal"> — {titleNote}</span>}
          </p>
          <p className="mt-1">{body}</p>
          {detail && <p className="mt-1 tabular-nums">{detail}</p>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
