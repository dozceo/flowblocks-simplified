import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getInstallationOctokit, GITHUB_APP_SECRETS } from './app.js';
import { getOwnedInstallation } from './installations.js';
import { fetchRepoTree, fetchFileContent, PRIORITY_FILES } from './tree.js';
import { analyzeRepository, groupCandidateDirectories, pickSampleFiles } from './analyzer.js';
import { repoIRToGraphIR } from './graphir.js';
import { reserveGithubAnalysis, releaseGithubAnalysis } from './metering.js';

// Caps total GitHub content-fetch calls per analysis regardless of repo size — protects both
// function execution time and the installation's GitHub API rate limit.
const MAX_TOTAL_FILE_FETCHES = 120;

function mapGithubError(err) {
  const status = err?.status;
  if (status === 401 || status === 403) return new HttpsError('permission-denied', 'FlowBlocks no longer has access to that repository on GitHub.');
  if (status === 404) return new HttpsError('not-found', 'That repository or branch could not be found — it may have been renamed, transferred, or deleted.');
  if (status === 429) return new HttpsError('resource-exhausted', 'GitHub API rate limit reached. Try again in a few minutes.');
  return new HttpsError('unavailable', 'Could not reach GitHub right now.');
}

async function safeFetch(octokit, owner, repo, path, ref) {
  try { return await fetchFileContent(octokit, owner, repo, path, ref); }
  catch (_) { return null; } // one unreadable file must never fail the whole analysis
}

/**
 * Orchestrates a full repository analysis: structural snapshot → capped, prioritized content
 * fetch → deterministic RepoIR → GraphIR conversion. Never clones the repository; never fetches
 * more than MAX_TOTAL_FILE_FETCHES files regardless of repo size — a "Large repository detected"
 * outcome (repoIR.meta.truncated / analysisTruncated) is a normal, non-failing result.
 */
export const githubAnalyzeRepository = onCall({
  region: 'us-central1', secrets: GITHUB_APP_SECRETS, timeoutSeconds: 180
}, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const uid = request.auth.uid;
  const { installationId, owner, repo, branch } = request.data || {};
  if (!installationId || !owner || !repo || !branch) {
    throw new HttpsError('invalid-argument', 'installationId, owner, repo and branch are required.');
  }
  await getOwnedInstallation(uid, installationId);

  const reservation = await reserveGithubAnalysis(uid);
  if (!reservation.accepted) {
    throw new HttpsError('resource-exhausted', 'Repository analysis allowance for this billing period is used up.', {
      code: 'GITHUB_ANALYSIS_LIMIT_REACHED', limit: reservation.limit, periodEnd: reservation.periodEnd
    });
  }

  try {
    const octokit = getInstallationOctokit(installationId);
    let treeResult;
    try { treeResult = await fetchRepoTree(octokit, owner, repo, branch); }
    catch (err) { throw mapGithubError(err); }

    const filesToFetch = new Set(
      treeResult.tree.map((e) => e.path).filter((p) => PRIORITY_FILES.some((re) => re.test(p)))
    );
    for (const [, info] of groupCandidateDirectories(treeResult.tree)) {
      if (!info.category) continue;
      for (const path of pickSampleFiles(info.files)) filesToFetch.add(path);
    }

    const fileContents = new Map();
    let fetches = 0;
    for (const path of filesToFetch) {
      if (fetches >= MAX_TOTAL_FILE_FETCHES) break;
      fetches++;
      const content = await safeFetch(octokit, owner, repo, path, treeResult.sha);
      if (content != null) fileContents.set(path, content);
    }

    const repoIR = analyzeRepository({ tree: treeResult.tree, truncated: treeResult.truncated, fileContents });
    const graphIR = repoIRToGraphIR(repoIR, { owner, repo, sha: treeResult.sha });

    return {
      repoIR,
      graphIR: { nodes: graphIR.nodes, edges: graphIR.edges, groups: graphIR.groups, modules: graphIR.modules },
      defaultInclude: graphIR.defaultInclude,
      meta: { owner, repo, branch, sha: treeResult.sha, generatedAt: Date.now(), remaining: reservation.remaining, limit: reservation.limit }
    };
  } catch (err) {
    await releaseGithubAnalysis(uid);
    if (err instanceof HttpsError) throw err;
    throw new HttpsError('internal', 'Repository analysis failed. Try again shortly.');
  }
});
