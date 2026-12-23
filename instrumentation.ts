/** Prove every schedule before the first visitor arrives. It takes several seconds. */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { loadShelf } = await import("@/web/shelf");
  await loadShelf();
}
