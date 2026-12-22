import assert from "node:assert/strict";
import { fetchAllGithubReleases } from "../server/github-releases.js";

const pageOne = Array.from({ length: 100 }, (_, index) => ({
  id: index + 1,
  tag_name: `0.6.${index}-alpha`,
  assets: [{ name: `Moon-${index}.apk`, browser_download_url: `https://example.test/${index}.apk` }]
}));
const pageTwo = [
  { id: 101, tag_name: "0.7.0-alpha", assets: [{ name: "Moon-101.apk" }] },
  { id: 102, tag_name: "0.7.0", assets: [{ name: "Moon-102.apk" }] }
];
const requested = [];
const fakeFetch = async (input, options) => {
  const url = new URL(String(input));
  requested.push({ page: Number(url.searchParams.get("page")), perPage: Number(url.searchParams.get("per_page")), headers: options.headers });
  const items = Number(url.searchParams.get("page")) === 1 ? pageOne : pageTwo;
  return new Response(JSON.stringify(items), {
    status: 200,
    headers: { "Content-Type": "application/json" }
  });
};

const releases = await fetchAllGithubReleases(fakeFetch, "test-token");
assert.equal(releases.length, 102, "all pages of published GitHub releases must be returned");
assert.deepEqual(requested.map((entry) => entry.page), [1, 2]);
assert.ok(requested.every((entry) => entry.perPage === 100));
assert.ok(requested.every((entry) => entry.headers.Authorization === "Bearer test-token"));
assert.equal(releases[101].tag_name, "0.7.0");
console.log("GitHub release pagination test passed (102 releases across 2 pages).");
