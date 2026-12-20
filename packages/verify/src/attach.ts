// Usage: VERIFY_COMMENT_TOKEN=<token> node packages/verify/src/attach.ts <report folder> <owner/repo>
// Uploads each screenshot that report.md shows to GitHub, the way `gh --attach` does, and points the
// report at the uploaded copies. GitHub accepts these uploads only from a personal token. Without
// one, or when an upload fails, the report drops the images and keeps the rest.
import { readFileSync, writeFileSync } from "node:fs";

const [folder, repository] = process.argv.slice(2);
if (!folder || !repository) {
  throw new Error("Usage: node packages/verify/src/attach.ts <report folder> <owner/repo>");
}
const token = process.env.VERIFY_COMMENT_TOKEN;
const reportPath = `${folder}/report.md`;
const report = readFileSync(reportPath, "utf-8");
const images = [...report.matchAll(/!\[[^\]]*\]\((shots\/[^)]+)\)/g)].map(
  (match) => match[1] ?? "",
);

async function upload(repositoryId: number, path: string): Promise<string> {
  const query = new URLSearchParams({
    name: path.split("/").pop() ?? path,
    content_type: "image/jpeg",
    repository_id: String(repositoryId),
  });
  const response = await fetch(`https://uploads.github.com/user-attachments/assets?${query}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "content-type": "application/octet-stream",
    },
    body: readFileSync(`${folder}/${path}`),
  });
  const asset: unknown = await response.json().catch(() => undefined);
  const url = typeof asset === "object" && asset !== null ? Reflect.get(asset, "url") : undefined;
  if (!response.ok || typeof url !== "string") {
    throw new Error(`upload of ${path}: HTTP ${response.status}`);
  }

  return url;
}

async function attached(): Promise<string> {
  if (!token || images.length === 0) {
    throw new Error(token ? "no images" : "no VERIFY_COMMENT_TOKEN");
  }
  const response = await fetch(`https://api.github.com/repos/${repository}`, {
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" },
  });
  const body: unknown = await response.json().catch(() => undefined);
  const id = typeof body === "object" && body !== null ? Reflect.get(body, "id") : undefined;
  if (typeof id !== "number") {
    throw new Error(`repository ${repository}: HTTP ${response.status}`);
  }
  let text = report;
  for (const path of new Set(images)) {
    text = text.replaceAll(`](${path})`, `](${await upload(id, path)})`);
  }

  return text;
}

try {
  writeFileSync(reportPath, await attached());
  console.log(`attached ${images.length} screenshots`);
} catch (error) {
  writeFileSync(reportPath, report.replaceAll(/^!\[[^\]]*\]\(shots\/[^)]+\)\n?/gm, ""));
  console.log(
    `screenshots not attached: ${error instanceof Error ? error.message : String(error)}`,
  );
}
