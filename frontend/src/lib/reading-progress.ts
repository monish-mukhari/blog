export const shouldSaveReadingProgress = (previous: number, next: number) =>
  previous < 0.95 && (next - previous >= 0.1 || next >= 0.95);
