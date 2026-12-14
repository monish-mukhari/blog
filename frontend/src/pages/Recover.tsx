import axios from 'axios';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BACKEND_URL } from '../config';
export function Recover() {
  const [token] = useState(() => location.hash.slice(1));
  const [value, setValue] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  return (
    <main className="container-main max-w-lg py-24">
      <h1 className="font-display text-4xl font-semibold">Account recovery</h1>
      {!done && (
        <form
          className="my-8 grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await axios.post(
                BACKEND_URL + '/api/v1/user/' + (token ? 'reset' : 'forgot'),
                token ? { token, password: value } : { email: value }
              );
              if (token) {
                localStorage.removeItem('token');
                history.replaceState(null, '', '/recover');
              }
              setMessage(
                token
                  ? 'Password changed. Sign in again.'
                  : 'If your account exists, check your email for a link valid for 15 minutes.'
              );
              setDone(true);
            } catch (err) {
              setMessage((axios.isAxiosError(err) && err.response?.data?.error) || 'Please try again.');
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            {token ? 'New password (10 or more characters)' : 'Account email'}
            <input
              required
              minLength={token ? 10 : 1}
              maxLength={254}
              type={token ? 'password' : 'email'}
              autoComplete={token ? 'new-password' : 'email'}
              className="mt-2 w-full rounded-lg border bg-transparent p-3"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
          <button disabled={busy} className="rounded-xl bg-blue-600 p-3 text-white">
            {token ? 'Change password' : 'Send recovery link'}
          </button>
        </form>
      )}
      <p role="status" className="my-5">
        {message}
      </p>
      <Link className="underline" to="/signin">
        Back to sign in
      </Link>
    </main>
  );
}
