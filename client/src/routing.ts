export type Page = 'landing' | 'analyzer';

/** The analyzer is at #analyze; every other hash (or none) shows the landing page. */
export function pageFromHash(hash: string): Page {
  return hash === '#analyze' ? 'analyzer' : 'landing';
}
