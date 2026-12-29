// Vite handles CSS imports (bundled fonts, the Ant Design reset, our styles).
declare module '*.css';

// Set by public/publik-report-start.js: where the app keeps that the person saw the onboarding step.
interface Window { publikStepStore?: { get: () => Promise<boolean>; set: () => Promise<boolean> } }
