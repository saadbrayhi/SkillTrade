import { useRef, useCallback, useEffect } from 'react';

/**
 * Throttle hook - limits function execution to once per specified delay
 * @param callback Function to throttle
 * @param delay Delay in milliseconds
 * @returns Throttled function
 */
export function useThrottle<Args extends unknown[]>(
    callback: (...args: Args) => void,
    delay: number
): (...args: Args) => void {
    const lastRun = useRef(0);
    const timeoutRef = useRef<NodeJS.Timeout | undefined>(undefined);

    useEffect(() => () => clearTimeout(timeoutRef.current), []);

    return useCallback(
        (...args: Args) => {
            const now = Date.now();
            const timeSinceLastRun = now - lastRun.current;

            if (timeSinceLastRun >= delay) {
                clearTimeout(timeoutRef.current);
                callback(...args);
                lastRun.current = now;
            } else {
                // Schedule for later
                if (timeoutRef.current) {
                    clearTimeout(timeoutRef.current);
                }
                timeoutRef.current = setTimeout(
                    () => {
                        callback(...args);
                        lastRun.current = Date.now();
                    },
                    delay - timeSinceLastRun
                );
            }
        },
        [callback, delay]
    );
}
