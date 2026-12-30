import { useEffect } from 'react';

// Calls it when the reader comes back to this tab. It must stay the same
// function; with undefined nothing is listened for.
export function useComeBack(onBack: (() => void) | undefined): void {
  useEffect(() => {
    if (!onBack) return;
    const look = () => {
      if (document.visibilityState === 'visible') onBack();
    };
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [onBack]);
}
