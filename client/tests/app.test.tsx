import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import App from '../src/App';
import { pageFromHash } from '../src/routing';

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderAtHash(hash: string): string {
  vi.stubGlobal('window', { location: { hash } });
  return renderToStaticMarkup(<App />);
}

describe('pageFromHash', () => {
  it('uses #analyze for the analyzer and anything else for the landing page', () => {
    expect(pageFromHash('#analyze')).toBe('analyzer');
    expect(pageFromHash('')).toBe('landing');
    expect(pageFromHash('#')).toBe('landing');
    expect(pageFromHash('#something-else')).toBe('landing');
  });
});

describe('landing page', () => {
  it('shows the landing content and two Try it links to #analyze', () => {
    const html = renderToStaticMarkup(<App />);

    expect(html).toContain('HandoverGit');
    expect(html).toContain('Find what only one person knows,');
    expect(html).toContain('before they leave.');
    expect(html.match(/href="#analyze"/g)).toHaveLength(2);
    expect(html.match(/Try it<\/a>/g)).toHaveLength(2);

    expect(html).toContain('The problem');
    expect(html).toContain('Often only one person has worked on a part of a club project.');
    expect(html).toContain('Find risky files');
    expect(html).toContain('See files that depend mostly on one person.');
    expect(html).toContain('What if they leave?');
    expect(html).toContain('Get that person&#x27;s files in handover order.');
    expect(html).toContain('Who can learn it');
    expect(html).toContain('See a suggested teammate when history shows one.');

    expect(html).not.toContain('GitHub repository link');
    expect(html).not.toContain('id="analyze-form"');
    expect(html).not.toContain('Ownership results');
  });
});

describe('analyzer page', () => {
  it('shows the form and a Back link at #analyze, without the landing cards', () => {
    const html = renderAtHash('#analyze');

    expect(html).toContain('GitHub repository link');
    expect(html).toContain('id="analyze-form"');
    expect(html).toContain('>Back</a>');
    expect(html).not.toContain('Find what only one person knows,');
    expect(html).not.toContain('The problem');
    expect(html).not.toContain('Ownership results');
  });
});
