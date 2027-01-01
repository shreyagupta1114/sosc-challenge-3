import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { analyzeRepository } from './api';
import type { FileOwnership } from './api';
import {
  backupStatus,
  commitCountLabel,
  handoverFiles,
  handoverPlanText,
  mainAuthors,
  START_FILE_LIMIT,
  startHeading,
  successorReason,
} from './handover';
import { pageFromHash } from './routing';
import type { Page } from './routing';
import { formatShare, summarizeFlagged, topFlaggedAuthor } from './summary';

export const SAMPLE_REPO_URL = 'https://github.com/githubtraining/hellogitworld';

type CopyStatus = 'idle' | 'copied' | 'error';

function HandoverRow({ file }: { file: FileOwnership }) {
  const status = backupStatus(file);
  const barWidth = Math.min(100, Math.max(0, file.share * 100));

  return (
    <li className="handover-row">
      <span className="file-path">{file.path}</span>
      <div className="ownership">
        <span className="ownership-bar" aria-hidden="true">
          <span className="ownership-fill" style={{ width: `${barWidth}%` }} />
        </span>
        <span className="ownership-value">{formatShare(file.share)}</span>
      </div>
      <span className="commit-count">{commitCountLabel(file.commitCount)}</span>
      <div className="backup" title={successorReason(file)}>
        <span className={`backup-label backup-${status.level}`}>{status.label}</span>
        {file.successor !== null && (
          <span className="backup-person">{file.successor.author}</span>
        )}
      </div>
    </li>
  );
}

export default function App() {
  const [page, setPage] = useState<Page>(() =>
    typeof window === 'undefined' ? 'landing' : pageFromHash(window.location.hash),
  );
  const [url, setUrl] = useState('');
  const [files, setFiles] = useState<FileOwnership[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [selectedAuthor, setSelectedAuthor] = useState('');
  const [copyStatus, setCopyStatus] = useState<CopyStatus>('idle');
  const copyTimer = useRef<number | null>(null);

  useEffect(() => {
    function handleHashChange() {
      setPage(pageFromHash(window.location.hash));
    }

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    };
  }, []);

  function resetCopy() {
    if (copyTimer.current !== null) {
      window.clearTimeout(copyTimer.current);
      copyTimer.current = null;
    }
    setCopyStatus('idle');
  }

  async function runAnalysis(repoUrl: string) {
    setLoading(true);
    setError(null);
    setFiles(null);
    setSelectedAuthor('');
    setOnlyFlagged(false);
    resetCopy();

    try {
      const rows = await analyzeRepository(repoUrl);
      setFiles(rows);
      setSelectedAuthor(topFlaggedAuthor(rows));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    void runAnalysis(url);
  }

  function handleSampleRepo() {
    if (loading) return;
    setUrl(SAMPLE_REPO_URL);
    void runAnalysis(SAMPLE_REPO_URL);
  }

  function handleAuthorChange(author: string) {
    resetCopy();
    setSelectedAuthor(author);
  }

  async function handleCopy() {
    if (files === null || selectedAuthor === '') return;
    const plan = handoverPlanText(selectedAuthor, files);
    if (plan === '') return;

    if (copyTimer.current !== null) {
      window.clearTimeout(copyTimer.current);
      copyTimer.current = null;
    }
    setCopyStatus('idle');

    try {
      await navigator.clipboard.writeText(plan);
      setCopyStatus('copied');
      copyTimer.current = window.setTimeout(() => {
        setCopyStatus('idle');
        copyTimer.current = null;
      }, 2000);
    } catch {
      setCopyStatus('error');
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
  const topFiles = leavingFiles.slice(0, START_FILE_LIMIT);
  const restFiles = leavingFiles.slice(START_FILE_LIMIT);
  const copyLabel =
    copyStatus === 'copied'
      ? 'Copied'
      : copyStatus === 'error'
        ? 'Could not copy'
        : 'Copy handover plan';

  if (page === 'landing') {
    return (
      <main className="page landing-page">
        <header className="topbar">
          <a className="brand" href="#">
            HandoverGit
          </a>
          <a className="btn btn-small" href="#analyze">
            Check your repo
          </a>
        </header>

        <section className="landing-hero" aria-labelledby="landing-heading">
          <div className="hero-copy">
            <h1 id="landing-heading">
              Find what only one person knows,{' '}
              <span className="heading-accent">before they leave.</span>
            </h1>
            <p className="hero-line">
              See which parts of a club project depend on one person, before they graduate or get
              busy.
            </p>
            <div className="hero-actions">
              <a className="btn btn-large" href="#analyze">
                Check your repo
              </a>
            </div>
          </div>

          <aside className="hero-preview" aria-label="Example handover plan">
            <div className="preview-head">
              <span className="preview-tag">Example</span>
              <span className="preview-note">Handover plan for Priya Shah</span>
            </div>
            <ul className="preview-rows">
              <li className="preview-row">
                <div className="preview-row-top">
                  <span className="file-path">src/events/checkin.ts</span>
                  <span className="preview-percent">100.0%</span>
                </div>
                <span className="preview-bar" aria-hidden="true">
                  <span className="preview-bar-fill" style={{ width: '100%' }} />
                </span>
                <div className="preview-row-meta">
                  <span className="commit-count">12 commits</span>
                  <span className="backup-label backup-possible">Possible backup</span>
                  <span className="backup-person">Jordan Lee</span>
                </div>
              </li>
              <li className="preview-row">
                <div className="preview-row-top">
                  <span className="file-path">src/api/attendance.ts</span>
                  <span className="preview-percent">84.0%</span>
                </div>
                <span className="preview-bar" aria-hidden="true">
                  <span className="preview-bar-fill" style={{ width: '84%' }} />
                </span>
                <div className="preview-row-meta">
                  <span className="commit-count">7 commits</span>
                  <span className="backup-label backup-weak">Weak backup</span>
                  <span className="backup-person">Marco Ruiz</span>
                </div>
              </li>
              <li className="preview-row">
                <div className="preview-row-top">
                  <span className="file-path">scripts/deploy.sh</span>
                  <span className="preview-percent">92.0%</span>
                </div>
                <span className="preview-bar" aria-hidden="true">
                  <span className="preview-bar-fill" style={{ width: '92%' }} />
                </span>
                <div className="preview-row-meta">
                  <span className="commit-count">4 commits</span>
                  <span className="backup-label backup-none">No backup yet</span>
                </div>
              </li>
            </ul>
          </aside>
        </section>

        <section className="feature-grid" aria-label="What HandoverGit shows you">
          <article className="feature-card">
            <span className="feature-index" aria-hidden="true">
              01
            </span>
            <h2>The problem</h2>
            <p>Often only one person has worked on a part of a club project.</p>
          </article>
          <article className="feature-card">
            <span className="feature-index" aria-hidden="true">
              02
            </span>
            <h2>Find risky files</h2>
            <p>See files that depend mostly on one person.</p>
          </article>
          <article className="feature-card">
            <span className="feature-index" aria-hidden="true">
              03
            </span>
            <h2>What if they leave?</h2>
            <p>Get that person's files in handover order.</p>
          </article>
          <article className="feature-card">
            <span className="feature-index" aria-hidden="true">
              04
            </span>
            <h2>Who can learn it</h2>
            <p>See a suggested teammate when history shows one.</p>
          </article>
        </section>
      </main>
    );
  }

  return (
    <main className="page analyzer-page">
      <header className="topbar">
        <a className="brand" href="#">
          HandoverGit
        </a>
        <a className="back-link" href="#">
          Back
        </a>
      </header>

      <section className="analyzer-header">
        <h1>Check a repository</h1>
        <p>Paste a public GitHub repository link to see which files depend mostly on one person.</p>
      </section>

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
          <button type="submit" className="btn" disabled={loading}>
            {loading ? 'Analyzing…' : 'Analyze'}
          </button>
        </div>
        <div className="form-helper">
          <button
            type="button"
            className="sample-button"
            onClick={handleSampleRepo}
            disabled={loading}
          >
            Try a sample repo
          </button>
        </div>
      </form>

      {loading && (
        <p className="notice loading" role="status">
          <span className="spinner" aria-hidden="true" />
          Cloning and reading the Git history. This can take a minute.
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
                      onChange={(event) => handleAuthorChange(event.target.value)}
                    >
                      {authors.map((author) => (
                        <option key={author} value={author}>
                          {author}
                        </option>
                      ))}
                    </select>
                  </div>

                  {leavingFiles.length === 0 ? (
                    <p className="notice empty handover-empty">
                      No flagged files where {selectedAuthor} is the main author.
                    </p>
                  ) : (
                    <>
                      <div className="start-bar">
                        <h3 className="start-heading">{startHeading(topFiles.length)}</h3>
                        <button
                          type="button"
                          className="btn btn-secondary btn-small"
                          onClick={() => void handleCopy()}
                          aria-live="polite"
                        >
                          {copyLabel}
                        </button>
                      </div>
                      <ol className="handover-rows">
                        {topFiles.map((file) => (
                          <HandoverRow key={file.path} file={file} />
                        ))}
                      </ol>

                      {restFiles.length > 0 && (
                        <details className="collapsed-section handover-rest">
                          <summary>
                            Show remaining {restFiles.length}{' '}
                            {restFiles.length === 1 ? 'file' : 'files'}
                          </summary>
                          <ol className="handover-rows">
                            {restFiles.map((file) => (
                              <HandoverRow key={file.path} file={file} />
                            ))}
                          </ol>
                        </details>
                      )}
                    </>
                  )}
                </section>
              )}

              <details className="collapsed-section table-details">
                <summary>
                  Show full table ({summary.total} {summary.total === 1 ? 'file' : 'files'})
                </summary>
                <div className="full-table-content">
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
                      No flagged files to display. Untick “Show only flagged files” to see all
                      files.
                    </p>
                  ) : (
                    <div className="table-wrap">
                      <table>
                        <caption>
                          Flagged files are listed first, then by main share (highest first), then
                          by path.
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
                </div>
              </details>
            </>
          )}
        </section>
      )}
    </main>
  );
}
