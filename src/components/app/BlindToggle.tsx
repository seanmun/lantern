'use client';

import { useSyncExternalStore } from 'react';
import { isBlind, setBlind, subscribeBlind } from '@/utils/blind';

/** Whether blind mode is on, reactive. */
export function useBlind(): boolean {
  return useSyncExternalStore(subscribeBlind, isBlind, () => false);
}

/** Header button: hide dollar values and token amounts, leaving percentages. */
export function BlindToggle() {
  const blind = useBlind();
  const label = blind ? 'Show amounts' : 'Hide amounts, leaving percentages';
  return (
    <button
      type="button"
      onClick={() => setBlind(!blind)}
      aria-pressed={blind}
      aria-label={label}
      title={label}
      className={`flex h-10 items-center gap-1.5 rounded-full px-3 font-semibold sm:px-4 ${blind ? 'bg-ink text-surface hover:opacity-90' : 'bg-soft text-ink hover:bg-line'}`}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
        {blind
          ? <path d="M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c6 0 9.5 6 9.5 6a16 16 0 0 1-2.9 3.6M6.5 7.6A15.600 15.600 0 0 0 2.500 12s3.500 6 9.500 6a9.400 9.400 0 0 0 3.900-.8M9.900 9.900a3 3 0 0 0 4.200 4.200" />
          : <path d="M2.500 12s3.500-6 9.500-6 9.500 6 9.500 6-3.500 6-9.500 6-9.500-6-9.500-6zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />}
      </svg>
      <span className="hidden sm:inline">{blind ? 'Blinded' : 'Blind'}</span>
    </button>
  );
}
