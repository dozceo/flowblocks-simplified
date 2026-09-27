const MAX_FILE_BYTES = 50 * 1024;

// Files worth reading before file-tree classification even starts — manifests and framework
// config carry more architectural signal per byte than almost anything else in a repo.
export const PRIORITY_FILES = [
  /^package\.json$/, /^vite\.config\.[cm]?[jt]s$/, /^next\.config\.[cm]?[jt]s$/, /^firebase\.json$/,
  /^firestore\.rules$/, /^Dockerfile$/, /^docker-compose\.ya?ml$/, /^README(\.\w+)?$/i,
  /^\.env\.example$/, /^tsconfig(\..+)?\.json$/, /^jsconfig(\..+)?\.json$/, /^pyproject\.toml$/,
  /^requirements\.txt$/, /^go\.mod$/, /^Cargo\.toml$/, /^pom\.xml$/, /^build\.gradle(\.kts)?$/,
  /^\.github\/workflows\/.+\.ya?ml$/
];

/** Resolves a branch to its tip commit and fetches the full recursive tree (paths + sizes only,
 * never blob content) — a structural snapshot, not a clone. Propagates GitHub's own `truncated`
 * flag for genuinely huge trees. */
export async function fetchRepoTree(octokit, owner, repo, branch) {
  const { data: branchData } = await octokit.rest.repos.getBranch({ owner, repo, branch });
  const sha = branchData.commit.sha;
  const { data: treeData } = await octokit.rest.git.getTree({ owner, repo, tree_sha: sha, recursive: 'true' });
  return {
    sha,
    truncated: !!treeData.truncated,
    tree: treeData.tree
      .filter((entry) => entry.type === 'blob')
      .map((entry) => ({ path: entry.path, size: entry.size || 0 }))
  };
}

/** Fetches one file's decoded text content. Returns null (never throws) for anything binary,
 * oversized, or otherwise unreadable — callers treat a missing file as "skip," not a fatal error,
 * so one unreadable file never fails the whole analysis. */
export async function fetchFileContent(octokit, owner, repo, path, ref) {
  const { data } = await octokit.rest.repos.getContent({ owner, repo, path, ref });
  if (Array.isArray(data) || data.type !== 'file' || !data.content) return null;
  if (data.size > MAX_FILE_BYTES) return null;
  return Buffer.from(data.content, data.encoding || 'base64').toString('utf8');
}
