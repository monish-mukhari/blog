import { PrismaClient } from './generated/prisma/client';
import { PrismaNeon } from '@prisma/adapter-neon';
import { neonConfig } from '@neondatabase/serverless';

// Simple queries use HTTP; operations requiring transactions use short-lived
// WebSockets. Never share a connection pool between Worker requests.
neonConfig.poolQueryViaFetch = true;

export const createDatabaseAdapter = (url: string) => {
  if (!/^postgres(?:ql)?:\/\//.test(url)) {
    throw new Error('DATABASE_URL must be a Neon PostgreSQL connection string.');
  }
  return new PrismaNeon({ connectionString: url, max: 3, connectionTimeoutMillis: 15000 });
};

export const createDatabase = (url: string) => new PrismaClient({ adapter: createDatabaseAdapter(url) });

export type Database = ReturnType<typeof createDatabase>;

type DatabaseContext = { env: { DATABASE_URL: string } };
const databases = new WeakMap<DatabaseContext, Database>();

export const getDatabase = (context: DatabaseContext): Database => {
  let database = databases.get(context);
  if (!database) {
    database = createDatabase(context.env.DATABASE_URL);
    databases.set(context, database);
  }
  return database;
};

export const closeDatabase = async (context: DatabaseContext) => {
  const database = databases.get(context);
  databases.delete(context);
  await database?.$disconnect();
};
