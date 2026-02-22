export const APP_HOST = process.env.APP_HOST ?? "localhost";

export const LOG_LEVEL = process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'production' ? 'info' : 'debug');
export const IS_DEBUG = LOG_LEVEL === 'debug';
