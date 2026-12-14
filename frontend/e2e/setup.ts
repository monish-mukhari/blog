import { createServer } from 'vite';
export default async function setup() {
  const server = await createServer({
    server: { host: '127.0.0.1', port: 5193, strictPort: true },
    define: { 'import.meta.env.VITE_BACKEND_URL': JSON.stringify('http://127.0.0.1:5193') }
  });
  await server.listen();
  return async () => server.close();
}
