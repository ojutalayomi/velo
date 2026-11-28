/** Waits for every job the route handed to `after()` (see test-shims/after.js). */
export async function flushAfter() {
  const jobs = ((globalThis as { __afterJobs?: Promise<unknown>[] }).__afterJobs ??= []);
  await Promise.all(jobs.splice(0));
}
