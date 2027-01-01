import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { analyzeRepository } from './api';
import type { FileOwnership } from './api';
import {
  commitCountLabel,
  handoverFiles,
  handoverReason,
  mainAuthors,
  successorReason,
} from './handover';
import { formatShare, summarizeFlagged } from './summary';

export default function App() {
  const [url, setUrl] = useState('');
  const [files, setFiles] = useState<FileOwnership[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [selectedAuthor, setSelectedAuthor] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [scrollRequest, setScrollRequest] = useState(0);

  useEffect(() => {
    if (scrollRequest === 0) return;

    const form = document.getElementById('analyze-form');
    if (!form) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    form.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    document.getElementById('repo-url')?.focus({ preventScroll: true });
  }, [scrollRequest]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setFiles(null);
    setSelectedAuthor('');

    try {
      const rows = await analyzeRepository(url);
      setFiles(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  const summary = files === null ? null : summarizeFlagged(files);
  // The server already sorted the rows (flagged first, then share, then path).
  // Filtering keeps that order, so we never sort here.
  const visibleFiles =
    files === null ? [] : onlyFlagged ? files.filter((file) => file.flagged) : files;

  const authors = files === null ? [] : mainAuthors(files);
  // Flagged files for the chosen person, most commits first. This is separate
  // from the main table, which always keeps the server's order.
  const leavingFiles = files === null ? [] : handoverFiles(files, selectedAuthor);

  function handleTryIt() {
    setShowForm(true);
    setScrollRequest((count) => count + 1);
  }

  return (
    <main className="page">
      <header className="landing">
        <h1>HandoverGit</h1>
        <p className="tagline">Find what only one person knows, before they leave.</p>
        <p className="landing-problem">
          Club projects get stuck when the only person who worked on a part graduates or gets
          busy.
        </p>
        <ol className="landing-steps" aria-label="How it works">
          <li>Paste a repo link.</li>
          <li>See files that depend on one person.</li>
          <li>Plan who should learn them.</li>
        </ol>
        <div className="landing-actions">
          <button type="button" className="try-button" onClick={handleTryIt}>
            Try it
          </button>
          <p className="landing-note">Results are estimates from Git history.</p>
        </div>
      </header>

      {showForm && (
        <form id="analyze-form" className="analyze-form" onSubmit={handleSubmit}>
          <label htmlFor="repo-url">GitHub repository link</label>
          <div className="form-row">
            <input
              id="repo-url"
              type="text"
              inputMode="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://github.com/owner/repo"
              autoComplete="off"
              spellCheck={false}
            />
            <button type="submit" disabled={loading}>
              {loading ? 'Analyzing…' : 'Analyze'}
            </button>
          </div>
        </form>
      )}

      {loading && (
        <p className="notice loading" role="status">
          <span className="spinner" aria-hidden="true" />
          Analyzing the repository… this can take a few seconds.
        </p>
      )}

      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}

      {files !== null && summary !== null && (
        <section className="results" aria-label="Ownership results">
          {files.length === 0 ? (
            <p className="notice empty">
              No files to display. This repository has no files with counted text changes
              (lock files, binary files and deleted files are ignored).
            </p>
          ) : (
            <>
              <div className="summary">
                <p className="summary-line">
                  <strong>{summary.flagged}</strong> of <strong>{summary.total}</strong>{' '}
                  {summary.total === 1 ? 'file' : 'files'} flagged — mostly owned by one person (80%
                  or more of counted lines).
                </p>
                {summary.byAuthor.length > 0 && (
                  <div className="author-summary">
                    <span className="author-summary-label">Flagged files by main author:</span>
                    <ul className="author-counts">
                      {summary.byAuthor.map(({ author, count }) => (
                        <li key={author}>
                          {author} <span className="count">{count}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {summary.flagged > 0 && (
                <section className="handover" aria-labelledby="handover-title">
                  <h2 id="handover-title">What if this person leaves?</h2>
                  <div className="handover-control">
                    <label htmlFor="leaving-author">Choose a main author</label>
                    <select
                      id="leaving-author"
                      value={selectedAuthor}
                      onChange={(event) => setSelectedAuthor(event.target.value)}
                    >
                      <option value="">Select a person…</option>
                      {authors.map((author) => (
                        <option key={author} value={author}>
                          {author}
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedAuthor === '' ? (
                    <p className="handover-hint">
                      Pick a person to see only flagged files where they are the main author,
                      most-changed first.
                    </p>
                  ) : leavingFiles.length === 0 ? (
                    <p className="notice empty handover-empty">
                      No flagged files where {selectedAuthor} is the main author.
                    </p>
                  ) : (
                    <ol className="handover-list">
                      {leavingFiles.map((file) => (
                        <li key={file.path}>
                          <div className="handover-item-head">
                            <span className="file-path">{file.path}</span>
                            <span className="commit-pill">{commitCountLabel(file.commitCount)}</span>
                          </div>
                          <p className="handover-reason">{handoverReason(file)}</p>
                          <div className="successor">
                            <p className="successor-line">
                              {file.successor === null ? (
                                <strong className="no-successor">No backup yet</strong>
                              ) : (
                                <>
                                  <span className="successor-label">Who can learn it:</span>{' '}
                                  <strong>{file.successor.author}</strong>
                                </>
                              )}
                            </p>
                            <p className="successor-reason">{successorReason(file)}</p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              )}

              <label className="filter">
                <input
                  type="checkbox"
                  checked={onlyFlagged}
                  onChange={(event) => setOnlyFlagged(event.target.checked)}
                />
                Show only flagged files
              </label>

              {visibleFiles.length === 0 ? (
                <p className="notice empty">
                  No flagged files to display. Untick “Show only flagged files” to see all files.
                </p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <caption>
                      Flagged files are listed first, then by main share (highest first), then by
                      path.
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">File</th>
                        <th scope="col">Main author</th>
                        <th scope="col">Share</th>
                        <th scope="col">Other authors</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleFiles.map((file) => (
                        <tr key={file.path} className={file.flagged ? 'flagged' : undefined}>
                          <td>
                            <span className="file-path">{file.path}</span>
                            {file.flagged && <span className="badge">Flagged</span>}
                          </td>
                          <td>{file.mainAuthor}</td>
                          <td className="share-cell">{formatShare(file.share)}</td>
                          <td>
                            {file.otherAuthors.length === 0 ? (
                              <span className="muted">No one else</span>
                            ) : (
                              <ul className="other-authors">
                                {file.otherAuthors.map((other) => (
                                  <li key={other.author}>
                                    {other.author}{' '}
                                    <span className="muted">({formatShare(other.share)})</span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </main>
  );
}
