// Best-effort per-instance daily limits. Import attempts and paid analyses
// use separate counters so a failed download never spends an analysis.
export function makeLimiter(limit) {
  let day;
  const hits = new Map();
  return (req) => {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== day) {
      hits.clear();
      day = today;
    }
    const ip = (req.headers.get("x-forwarded-for") || "local").split(",")[0].trim();
    const count = (hits.get(ip) || 0) + 1;
    if (hits.size >= 5000 && count === 1) hits.delete(hits.keys().next().value);
    hits.set(ip, count);
    return count <= limit;
  };
}
