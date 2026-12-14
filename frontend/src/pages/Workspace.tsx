import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import axios from 'axios';
import { BACKEND_URL } from '../config';
import { AppBar } from '../components/AppBar';

const api = BACKEND_URL + '/api/v1/';
const headers = () => {
  const token = localStorage.getItem('token');
  return token ? { Authorization: 'Bearer ' + token } : undefined;
};
type Story = { id: string; title: string; slug: string; series?: { title: string; slug: string } };
type Entry = { id?: string; post: Story; note?: string; quote?: string; progress?: number };
export type LibraryData = { history: Entry[]; notes: Entry[]; saved: Entry[] };
type Views = Partial<LibraryData> & {
  title?: string;
  description?: string;
  posts?: (Story & { progress: number })[];
  items?: (Story & { bookmarks: number; claps: number; readingProgress: number; completed: number })[];
  reports?: {
    id: string;
    reason: string;
    details?: string;
    comment?: { body: string };
    post?: Story;
    reportedUserId?: string;
  }[];
};
const panel = 'block rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6';
const titleClass = 'font-display text-2xl font-semibold hover:underline';
export function Workspace({ view }: { view: 'library' | 'analytics' | 'series' | 'moderation' }) {
  const { slug } = useParams();
  const path = {
    library: 'learning/library',
    analytics: 'learning/analytics',
    series: 'learning/paths/' + slug,
    moderation: 'community/moderation/reports'
  }[view];
  const [data, setData] = useState<Views>();
  const [error, setError] = useState('');
  const [tick, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setData(undefined);
    setError('');
    axios
      .get<Views>(api + path, { headers: headers(), signal: controller.signal })
      .then((r) => setData(r.data))
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.response?.data?.error || 'Could not load this page.');
      });
    return () => controller.abort();
  }, [path, tick]);
  const [tab, setTab] = useState('In progress');
  const [query, search] = useState('');
  const rows =
    (tab === 'Notes'
      ? data?.notes
      : tab === 'Saved'
        ? data?.saved
        : data?.history?.filter(
            (x) =>
              tab === 'History' ||
              (tab === 'Completed' ? Number(x.progress) >= 0.95 : Number(x.progress) < 0.95)
          )) || [];
  const filtered = rows.filter((x) =>
    [x.post.title, x.note, x.quote, x.post.series?.title]
      .join(' ')
      .toLowerCase()
      .includes(query.toLowerCase())
  );
  const next = data?.posts?.find((p) => p.progress < 0.95);
  async function act(id: string, action: string) {
    if (!confirm(action === 'hide' ? 'Hide this comment?' : 'Dismiss this report?')) return;
    try {
      await axios.post(api + path + '/' + id, { action }, { headers: headers() });
      reload((n) => n + 1);
    } catch {
      setError('Could not update the report.');
    }
  }
  const title = {
    library: 'My library',
    series: data?.title || 'Learning path',
    analytics: 'Story analytics',
    moderation: 'Open reports'
  }[view];
  return (
    <div className="page-shell">
      <AppBar />
      <main className="container-main max-w-4xl py-12">
        <h1 className="mb-8 font-display text-5xl font-semibold">{title}</h1>
        <div className="grid gap-4">
          {error ? (
            <p role="alert">
              {error}{' '}
              <button onClick={() => reload((n) => n + 1)} className="underline">
                Retry
              </button>
            </p>
          ) : !data ? (
            'Loading...'
          ) : null}
          {data?.history && (
            <>
              <nav className="flex flex-wrap gap-2">
                {['In progress', 'Saved', 'Notes', 'Completed', 'History'].map((t) => (
                  <button
                    key={t}
                    className={
                      'rounded-full px-4 py-2 text-sm ' + (t === tab ? 'bg-blue-600 text-white' : 'border')
                    }
                    aria-pressed={t === tab}
                    onClick={() => setTab(t)}
                  >
                    {t}
                  </button>
                ))}
              </nav>
              <input
                aria-label="Search library"
                className="rounded-xl border bg-transparent p-3"
                placeholder="Search your recent 100 entries"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              {filtered.map(({ id, post, note, quote, progress }) => (
                <section className={panel} key={id || post.id}>
                  {post.series && (
                    <Link className="mb-2 block text-sm text-blue-600" to={'/series/' + post.series.slug}>
                      {post.series.title}
                    </Link>
                  )}
                  <Link className={titleClass} to={'/story/' + post.slug}>
                    {post.title}
                  </Link>
                  {progress !== undefined && (
                    <p className="mt-3 text-sm">
                      <progress value={progress} max={1} className="mr-3 accent-blue-600" />
                      {progress >= 0.95 ? 'Completed' : Math.round(progress * 100) + '% read'}
                    </p>
                  )}
                  {quote && (
                    <blockquote className="my-3 border-l-4 border-blue-500 pl-4 italic">{quote}</blockquote>
                  )}
                  <p className="whitespace-pre-wrap">{note}</p>
                </section>
              ))}
              {!filtered.length && (
                <p>
                  No entries here yet.{' '}
                  <Link className="underline" to="/blogs">
                    Explore stories
                  </Link>
                </p>
              )}
            </>
          )}
          {data?.posts && (
            <>
              <p>{data.description}</p>
              <p>
                {data.posts.filter((p) => p.progress >= 0.95).length} of {data.posts.length} lessons completed
              </p>
              {next && (
                <Link
                  to={'/story/' + next.slug}
                  className="w-fit rounded-lg bg-blue-600 px-5 py-3 text-white"
                >
                  Continue with {next.title}
                </Link>
              )}
              {data.posts.map((p, i) => (
                <Link key={p.id} className={panel} to={'/story/' + p.slug}>
                  {i + 1}. {p.title}{' '}
                  <span className="float-right">
                    {p.progress >= 0.95 ? 'Completed' : Math.round(p.progress * 100) + '%'}
                  </span>
                </Link>
              ))}
            </>
          )}
          {data?.items && (
            <>
              <p>
                Reading counts include signed-in readers with saved progress, excluding you. Completion starts
                at 95% of the story. Showing your latest 100 published stories.
              </p>
              {data.items.map((p) => (
                <section key={p.id} className={panel}>
                  <Link className={titleClass} to={'/story/' + p.slug}>
                    {p.title}
                  </Link>
                  <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
                    {Object.entries({
                      Readers: p.readingProgress,
                      Completions: p.completed,
                      Bookmarks: p.bookmarks,
                      Claps: p.claps
                    }).map(([label, count]) => (
                      <div key={label}>
                        <dt className="text-sm">{label}</dt>
                        <dd className="text-2xl font-semibold">{count}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
              {!data.items.length && <Link to="/publish">Write your first story</Link>}
            </>
          )}
          {data?.reports && (
            <>
              {data.reports.map((r) => (
                <section className={panel} key={r.id}>
                  <h2 className={titleClass}>{r.reason}</h2>
                  <p>{r.details}</p>
                  <p>{r.comment?.body}</p>
                  {r.post && <Link to={'/story/' + r.post.slug}>{r.post.title}</Link>}
                  <p>{r.reportedUserId}</p>
                  <div className="mt-4 flex gap-4 underline">
                    <button onClick={() => act(r.id, 'dismiss')}>Dismiss</button>
                    {r.comment && <button onClick={() => act(r.id, 'hide')}>Hide comment</button>}
                  </div>
                </section>
              ))}
              {!data.reports.length && 'No open reports.'}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
