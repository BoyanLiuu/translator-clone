"use client";

import { ArrowLeftRightIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { AUTO, asSupportedLanguage, languageName } from "@/lib/languages";

/**
 * Exchanges the two languages **and the two texts**, which is the whole point:
 * swapping is how a customer checks a translation by sending it back, and how
 * they recover from picking the pair the wrong way round. Moving the languages
 * alone leaves the original text being translated into its own language.
 *
 * **Disabled while the source is "Detect language" and nothing has been
 * detected yet,** because there is no language to move into the target slot. As
 * soon as a translation comes back, `detectedFrom` names one and the swap
 * becomes available — using the detected language, not `auto`, as the new
 * target.
 */
type SwapButtonProps = {
  from: string;
  to: string;
  /** What the provider detected, when `from` is `auto`. */
  detectedFrom?: string;
  /** The translated text, which becomes the new input. */
  result?: string;
  onSwap: (next: { from: string; to: string; text: string }) => void;
};

export const SwapButton = ({
  from,
  to,
  detectedFrom,
  result,
  onSwap,
}: SwapButtonProps) => {
  /**
   * `detectedFrom` is narrowed, because a detected language is not necessarily
   * one this app can translate *into*. Google reports languages the picker
   * does not list, and Hebrew under the legacy code `iw` rather than `he`.
   * Unnarrowed, swapping would put that code in the target slot, the endpoint
   * would reject it as `invalid`, and `savePrefs` would store a pair that
   * `loadPrefs` then refuses — silently resetting both languages *and* the
   * recent list on the customer's next visit.
   */
  const resolvedFrom = from === AUTO ? asSupportedLanguage(detectedFrom) : from;
  // Nothing to swap into the target slot, or nothing to put in the input.
  const disabled = resolvedFrom === undefined || !result;

  const description = disabled
    ? "Translate something first to swap the languages"
    : `Swap to ${languageName(to)} → ${languageName(resolvedFrom)}`;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          /**
           * `aria-disabled` rather than `disabled`, so the tooltip explaining
           * *why* it is unavailable can actually be read. The button variant
           * sets `disabled:pointer-events-none`, which means a truly disabled
           * button receives no pointer events and cannot take focus — so
           * Radix never opens the tooltip and the explanation is dead code in
           * the browser. jsdom misses this entirely, because Tailwind is not
           * loaded there.
           */
          aria-disabled={disabled}
          className={disabled ? "cursor-not-allowed opacity-50" : undefined}
          aria-label="Swap languages"
          onClick={() =>
            // Guarded by `disabled`, but narrowed here too: the handler is the
            // only place that knows both halves must be present, and a
            // `disabled` attribute is a UI state rather than a guarantee.
            resolvedFrom !== undefined && result
              ? onSwap({ from: to, to: resolvedFrom, text: result })
              : undefined
          }
        >
          <ArrowLeftRightIcon aria-hidden />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{description}</TooltipContent>
    </Tooltip>
  );
};
