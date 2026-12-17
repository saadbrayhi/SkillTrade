/**
 * Production-safe logger utility
 * Logs only in development, errors always logged
 */

const isDevelopment = process.env.NODE_ENV === 'development';

export const logger = {
    /**
     * Log information (development only)
     */
    log: (...args: unknown[]) => {
        if (isDevelopment) {
            console.log(...args);
        }
    },

    /**
     * Log errors (always logged)
     */
    error: (...args: unknown[]) => {
        console.error(...args);
    },

    /**
     * Log warnings (always logged)
     */
    warn: (...args: unknown[]) => {
        console.warn(...args);
    },

    /**
     * Log info (development only)
     */
    info: (...args: unknown[]) => {
        if (isDevelopment) {
            console.info(...args);
        }
    },

    /**
     * Log debug (development only)
     */
    debug: (...args: unknown[]) => {
        if (isDevelopment) {
            console.debug(...args);
        }
    },
};
