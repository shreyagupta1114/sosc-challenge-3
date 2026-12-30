import { useEffect, useState } from 'react';

type ServerStatus = 'checking' | 'online' | 'offline';

export default function App() {
  const [status, setStatus] = useState<ServerStatus>('checking');

  // Ask the server if it is alive as soon as the page opens.
  useEffect(() => {
    fetch('/api/health')
      .then((response) => {
        if (!response.ok) throw new Error('Server responded with an error');
        return response.json();
      })
      .then(() => setStatus('online'))
      .catch(() => setStatus('offline'));
  }, []);

  return (
    <main className="page">
      <h1>HandoverGit</h1>
      <p>Find out which files in a project depend mostly on one person.</p>
      <p className={`status status-${status}`}>
        Server: {status === 'checking' ? 'checking…' : status}
      </p>
    </main>
  );
}
