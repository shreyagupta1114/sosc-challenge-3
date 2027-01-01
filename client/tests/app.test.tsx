import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import App from '../src/App';

describe('App landing', () => {
  it('shows only the landing section before Try it is clicked', () => {
    const html = renderToStaticMarkup(<App />);

    expect(html).toContain('HandoverGit');
    expect(html).toContain('Find what only one person knows, before they leave.');
    expect(html).toContain('Try it');
    expect(html).not.toContain('GitHub repository link');
    expect(html).not.toContain('id="analyze-form"');
    expect(html).not.toContain('Ownership results');
  });
});
