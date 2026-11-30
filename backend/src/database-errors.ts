export const isDatabaseUnavailable = (error: unknown): boolean => {
  if (!(error instanceof Error)) return false;
  const code = 'code' in error ? String(error.code) : '';
  return (
    ['P1001', 'P1002', 'P1008', 'P1017', 'P2024'].includes(code) ||
    /exceeded (?:the )?quota|compute.*suspend|connection (?:timed out|terminated|refused)|fetch failed|error connecting to database/i.test(
      error.message
    )
  );
};
