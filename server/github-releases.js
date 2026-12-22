const OWNER = "NaLunedeveloper";
const REPOSITORY = "Moon-Launcher";
const API = `https://api.github.com/repos/${OWNER}/${REPOSITORY}/releases`;
const CACHE_TTL_MS = 2 * 60 * 1000;
let cache = { expiresAt: 0, releases: null, fetchedAt: null };

export async function fetchAllGithubReleases(fetchImpl = fetch, token = "") {
  const releases = [];
  let page = 1;
  while (true) {
    if (page > 100) throw new Error("GitHub release pagination exceeded 100 pages.");
    const url = new URL(API);
    url.searchParams.set("per_page", "100");
    url.searchParams.set("page", String(page));
    const headers = {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "Moon-Launcher-Website"
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetchImpl(url, { headers, cache: "no-store" });
    if (!response.ok) {
      const rateLimit = response.headers?.get?.("x-ratelimit-remaining");
      throw new Error(`GitHub Releases returned HTTP ${response.status} on page ${page} (remaining: ${rateLimit ?? "unknown"}).`);
    }
    const items = await response.json();
    if (!Array.isArray(items)) throw new Error("GitHub Releases returned an invalid response.");
    releases.push(...items);
    if (items.length < 100) break;
    page += 1;
  }
  return releases;
}

function json(data, status, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=60, stale-while-revalidate=120",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders
    }
  });
}

export async function onRequestGet({ env = {} }) {
  const now = Date.now();
  if (cache.releases && now < cache.expiresAt) {
    return json({
      repository: `${OWNER}/${REPOSITORY}`,
      source: "github",
      cached: true,
      fetched_at: cache.fetchedAt,
      total: cache.releases.length,
      releases: cache.releases
    }, 200);
  }

  try {
    const releases = await fetchAllGithubReleases(fetch, env.GITHUB_TOKEN || "");
    cache = {
      releases,
      fetchedAt: new Date().toISOString(),
      expiresAt: now + CACHE_TTL_MS
    };
    return json({
      repository: `${OWNER}/${REPOSITORY}`,
      source: "github",
      cached: false,
      fetched_at: cache.fetchedAt,
      total: releases.length,
      releases
    }, 200);
  } catch (error) {
    console.error("[moon] GitHub Releases sync failed:", error?.message || error);
    if (cache.releases) {
      return json({
        repository: `${OWNER}/${REPOSITORY}`,
        source: "github",
        cached: true,
        stale: true,
        fetched_at: cache.fetchedAt,
        total: cache.releases.length,
        releases: cache.releases
      }, 200, { "Warning": '110 - "Response is stale"' });
    }
    return json({
      ok: false,
      error: "github_releases_unavailable",
      message: "Не удалось получить список выпусков Moon Launcher с GitHub."
    }, 502);
  }
}
