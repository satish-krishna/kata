/* Demo folder names shared by the browser fixtures and the screens that start the browser demos.
 * Plain constants, so a screen can name a demo folder without importing the mock fixtures. */

/** The demo workspace that is already set up. */
export const DEMO_WORKSPACE_FOLDER = 'D:/Work/acme-commerce';
/** A demo folder that has repos but no committed `.hoshin.json`, so adding it runs setup. */
export const DEMO_SETUP_FOLDER = 'D:/Work/globex-billing';
/** A set-up demo workspace that is not in the list yet, so `?demo=add-workspace` shows its repositories in the add dialog. */
export const DEMO_ADD_FOLDER = 'D:/Work/initech-commerce';
/** The system and the description `?demo=start` triages. */
export const DEMO_START_SYSTEM = 'commerce';
export const DEMO_START_IDEA = 'Flag suspicious prices on import';
