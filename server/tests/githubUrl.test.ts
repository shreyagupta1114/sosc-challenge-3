import { describe, expect, it } from 'vitest';
import { parseGitHubUrl } from '../src/githubUrl.js';

describe('parseGitHubUrl', () => {
  describe('accepts valid links', () => {
    it('accepts a plain owner/repo link', () => {
      expect(parseGitHubUrl('https://github.com/facebook/react')).toEqual({
        ok: true,
        owner: 'facebook',
        repo: 'react',
      });
    });

    it('accepts a trailing slash', () => {
      expect(parseGitHubUrl('https://github.com/facebook/react/')).toEqual({
        ok: true,
        owner: 'facebook',
        repo: 'react',
      });
    });

    it('accepts a .git suffix', () => {
      expect(parseGitHubUrl('https://github.com/facebook/react.git')).toEqual({
        ok: true,
        owner: 'facebook',
        repo: 'react',
      });
    });

    it('accepts a .git suffix followed by a trailing slash', () => {
      expect(parseGitHubUrl('https://github.com/facebook/react.git/')).toEqual({
        ok: true,
        owner: 'facebook',
        repo: 'react',
      });
    });

    it('ignores spaces and newlines around the link (e.g. from copy-paste)', () => {
      expect(parseGitHubUrl('  https://github.com/facebook/react\n')).toEqual({
        ok: true,
        owner: 'facebook',
        repo: 'react',
      });
    });

    it('accepts digits and hyphens in the owner', () => {
      expect(parseGitHubUrl('https://github.com/student-club-2026/notes')).toEqual({
        ok: true,
        owner: 'student-club-2026',
        repo: 'notes',
      });
    });

    it('accepts dots, underscores and uppercase letters in the repo name', () => {
      expect(parseGitHubUrl('https://github.com/some-org/My.Project_v2-beta')).toEqual({
        ok: true,
        owner: 'some-org',
        repo: 'My.Project_v2-beta',
      });
    });

    it('accepts a one-character owner and repo', () => {
      expect(parseGitHubUrl('https://github.com/a/b')).toEqual({
        ok: true,
        owner: 'a',
        repo: 'b',
      });
    });
  });

  describe('rejects empty input', () => {
    it.each([
      ['empty string', ''],
      ['only spaces', '   '],
      ['undefined', undefined],
      ['null', null],
      ['a number', 42],
    ])('rejects %s', (_label, input) => {
      expect(parseGitHubUrl(input)).toEqual({
        ok: false,
        message: 'Please paste a GitHub repository link.',
      });
    });
  });

  describe('rejects links that are not https://github.com/owner/repo', () => {
    const invalidLinks: Array<[string, string]> = [
      ['http instead of https', 'http://github.com/facebook/react'],
      ['no scheme', 'github.com/facebook/react'],
      ['ssh link', 'git@github.com:facebook/react.git'],
      ['another host', 'https://gitlab.com/facebook/react'],
      ['a lookalike host', 'https://github.com.evil.com/facebook/react'],
      ['the www subdomain', 'https://www.github.com/facebook/react'],
      ['an uppercase host', 'https://GitHub.com/facebook/react'],
      ['a non-default port', 'https://github.com:8443/facebook/react'],
      ['a username in the link', 'https://user@github.com/facebook/react'],
      ['only an owner', 'https://github.com/facebook'],
      ['an extra path', 'https://github.com/facebook/react/tree/main'],
      ['an extra path after .git', 'https://github.com/facebook/react.git/extra'],
      ['a query string', 'https://github.com/facebook/react?tab=readme'],
      ['a fragment', 'https://github.com/facebook/react#readme'],
      ['a double slash', 'https://github.com/facebook//react'],
      ['a double trailing slash', 'https://github.com/facebook/react//'],
      ['a dot segment', 'https://github.com/facebook/./react'],
      ['a parent segment', 'https://github.com/facebook/x/../react'],
      ['a space inside', 'https://github.com/facebook/my repo'],
      ['an encoded space', 'https://github.com/facebook/my%20repo'],
      ['an underscore in the owner', 'https://github.com/face_book/react'],
      ['a dot in the owner', 'https://github.com/face.book/react'],
      ['an owner starting with a hyphen', 'https://github.com/-facebook/react'],
      ['an owner ending with a hyphen', 'https://github.com/facebook-/react'],
      ['a 40-character owner', `https://github.com/${'a'.repeat(40)}/react`],
      ['a repo that is just a dot', 'https://github.com/facebook/.'],
      ['a repo that is just two dots', 'https://github.com/facebook/..'],
      ['a repo that is only .git', 'https://github.com/facebook/.git'],
      ['a repo name over 100 characters', `https://github.com/facebook/${'r'.repeat(101)}`],
    ];

    it.each(invalidLinks)('rejects %s', (_label, link) => {
      expect(parseGitHubUrl(link)).toEqual({
        ok: false,
        message: 'Invalid link. Use the format https://github.com/owner/repo.',
      });
    });

    it('still accepts a 39-character owner and a 100-character repo', () => {
      const owner = 'a'.repeat(39);
      const repo = 'r'.repeat(100);
      expect(parseGitHubUrl(`https://github.com/${owner}/${repo}`)).toEqual({
        ok: true,
        owner,
        repo,
      });
    });
  });
});
