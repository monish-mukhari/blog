import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from './components/ProtectedRoute';
const Blog = lazy(() => import('./pages/Blog').then((m) => ({ default: m.Blog })));
const Blogs = lazy(() => import('./pages/Blogs').then((m) => ({ default: m.Blogs })));
const Home = lazy(() => import('./pages/Home').then((m) => ({ default: m.Home })));
const NotFound = lazy(() => import('./pages/NotFound').then((m) => ({ default: m.NotFound })));
const MyStories = lazy(() => import('./pages/MyStories').then((m) => ({ default: m.MyStories })));
const Publish = lazy(() => import('./pages/Publish').then((m) => ({ default: m.Publish })));
const Signin = lazy(() => import('./pages/Signin').then((m) => ({ default: m.Signin })));
const Signup = lazy(() => import('./pages/Signup').then((m) => ({ default: m.Signup })));
const Profile = lazy(() => import('./pages/Profile').then((m) => ({ default: m.Profile })));
const ProfileSettings = lazy(() =>
  import('./pages/ProfileSettings').then((m) => ({ default: m.ProfileSettings }))
);
const Notifications = lazy(() => import('./pages/Notifications').then((m) => ({ default: m.Notifications })));

const Recover = lazy(() => import('./pages/Recover').then((m) => ({ default: m.Recover })));
const Workspace = lazy(() => import('./pages/Workspace').then((m) => ({ default: m.Workspace })));
function App() {
  return (
    <BrowserRouter>
      <Suspense
        fallback={
          <p className="p-10" role="status">
            Loading...
          </p>
        }
      >
        <Routes>
          <Route path="/recover" element={<Recover />} />
          <Route path="/series/:slug" element={<Workspace key="series" view="series" />} />
          <Route
            path="/analytics"
            element={
              <ProtectedRoute>
                <Workspace key="analytics" view="analytics" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/moderation"
            element={
              <ProtectedRoute>
                <Workspace key="moderation" view="moderation" />
              </ProtectedRoute>
            }
          />
          <Route path="/" element={<Home />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/signin" element={<Signin />} />
          <Route path="/blog/:id" element={<Blog />} />
          <Route path="/story/:id" element={<Blog />} />
          <Route path="/blogs" element={<Blogs />} />
          <Route path="/author/:identifier" element={<Profile />} />
          <Route
            path="/publish"
            element={
              <ProtectedRoute>
                <Publish key="new" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/write/:id"
            element={
              <ProtectedRoute>
                <Publish key="existing" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/stories/mine"
            element={
              <ProtectedRoute>
                <MyStories />
              </ProtectedRoute>
            }
          />
          <Route
            path="/learning/continue"
            element={
              <ProtectedRoute>
                <Workspace key="library" view="library" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/notifications"
            element={
              <ProtectedRoute>
                <Notifications />
              </ProtectedRoute>
            }
          />
          <Route
            path="/settings/profile"
            element={
              <ProtectedRoute>
                <ProfileSettings />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
export default App;
