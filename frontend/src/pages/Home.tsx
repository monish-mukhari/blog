import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import axios from 'axios';
import { AppBar } from '../components/AppBar';
import { BlogCard } from '../components/BlogCard';
import { useBlogs } from '../hooks';
import { BACKEND_URL } from '../config';

export const Home = () => {
  const token = localStorage.getItem('token');
  const { blogs, loading, error, reload } = useBlogs({ sort: 'popular' });
  const [resume, setResume] = useState<{
    post: { title: string; slug: string; tags?: string[] };
    progress: number;
  }>();
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    axios
      .get(BACKEND_URL + '/api/v1/learning/continue', {
        headers: { Authorization: 'Bearer ' + token },
        signal: controller.signal
      })
      .then((r) => setResume(r.data.items[0]))
      .catch(() => {});
    return () => controller.abort();
  }, [token]);
  const candidates = blogs.filter((b, i) => (resume ? b.slug !== resume.post.slug : i > 0));
  const matches = resume
    ? candidates.filter((b) => !b.readingProgress && b.tags?.some((t) => resume.post.tags?.includes(t)))
    : [];
  const picks = matches.length ? matches : candidates;
  const paths = new Map(blogs.flatMap((b) => (b.series ? [[b.series.slug, b.series.title] as const] : [])));
  const tags = [...new Set(blogs.flatMap((b) => b.tags || []))].slice(0, 8);
  return (
    <div className="page-shell">
      <AppBar />
      <main className="container-main pb-20">
        <section className="grid items-center gap-10 border-b border-[var(--line)] py-12 md:grid-cols-[1.25fr_1fr] md:py-20">
          <div>
            <h1 className="font-display text-5xl font-semibold leading-[1.04] tracking-tight md:text-7xl">
              Write what you know.
              <br />
              <em className="text-[#2563eb]">Learn what matters.</em>
            </h1>
            <p className="my-6 max-w-md text-lg leading-8 text-[var(--muted)]">
              Follow a series, highlight a passage and test what you learned. Share your own lessons when
              you're ready.
            </p>
            <nav className="flex flex-wrap gap-3">
              <Link className="rounded-lg bg-blue-600 px-5 py-3 font-semibold text-white" to="/blogs">
                Explore stories
              </Link>
              <Link
                className="rounded-lg border border-[var(--line)] px-5 py-3 font-semibold"
                to={token ? '/learning/continue' : '/signup'}
              >
                {token ? 'My library' : 'Start writing'}
              </Link>
            </nav>
          </div>
          <aside className="rounded-3xl bg-[#142d60] p-8 text-white md:p-10">
            <p className="text-xs font-bold uppercase tracking-widest text-blue-200">
              {resume ? 'Continue reading' : blogs.length ? 'Most appreciated' : 'Publish on Inkwell'}
            </p>
            <Link
              className="my-5 block break-words font-display text-4xl font-semibold hover:underline"
              to={resume ? '/story/' + resume.post.slug : blogs[0] ? '/story/' + blogs[0].slug : '/publish'}
            >
              {resume?.post.title ||
                blogs[0]?.title ||
                (loading ? 'Loading...' : 'Teach something you learned today')}
            </Link>
            {resume ? (
              <progress className="w-full" value={resume.progress} max={1} />
            ) : (
              blogs[0] && (
                <p>
                  {blogs[0].author.name || 'Anonymous'} · {blogs[0].readingTime} min read
                </p>
              )
            )}
          </aside>
        </section>
        <nav className="my-7 flex flex-wrap gap-3">
          {tags.map((t) => (
            <Link
              className="rounded-full border border-[var(--line)] px-4 py-2 text-sm hover:underline"
              key={t}
              to={'/blogs?topic=' + encodeURIComponent(t)}
            >
              {t}
            </Link>
          ))}
        </nav>
        {paths.size > 0 && (
          <section className="mb-10">
            <h2 className="mb-4 font-display text-3xl font-semibold">Learning paths</h2>
            <div className="grid gap-4 md:grid-cols-3">
              {[...paths].map(([slug, title]) => (
                <Link
                  className="rounded-xl border border-[var(--line)] p-5 font-semibold hover:underline"
                  key={slug}
                  to={'/series/' + slug}
                >
                  {title} →
                </Link>
              ))}
            </div>
          </section>
        )}
        {error && (
          <p role="alert">
            {error}{' '}
            <button onClick={reload} className="underline">
              Try again
            </button>
          </p>
        )}
        {picks.length > 0 && (
          <h2 className="mb-4 font-display text-3xl font-semibold">
            {matches.length ? 'Based on your reading' : 'Popular stories'}
          </h2>
        )}
        <div className="grid gap-5 md:grid-cols-3">
          {picks.slice(0, 3).map((blog) => (
            <BlogCard key={blog.id} blog={blog} />
          ))}
        </div>
      </main>
    </div>
  );
};
