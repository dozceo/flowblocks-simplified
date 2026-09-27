import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getInstallationOctokit, GITHUB_APP_SECRETS } from './app.js';
import { getOwnedInstallation } from './installations.js';
import { fetchRepoTree, fetchFileContent, PRIORITY_FILES } from './tree.js';
import { analyzeRepository, groupCandidateDirectories, pickSampleFiles } from './analyzer.js';
import { analyzeRepositoryWithAI, AI_ANALYZER_SECRETS } from './aiAnalyzer.js';
import { repoIRToGraphIR } from './graphir.js';
import { reserveGithubAnalysis, releaseGithubAnalysis } from './metering.js';

// Caps total GitHub content-fetch calls per analysis regardless of repo size — protects both
// function execution time and the installation's GitHub API rate limit. Sampled across EVERY
// non-noise directory (not just ones the old directory-name heuristic recognized), since the AI
// path can infer a directory's role from its content rather than needing its name to match.
const MAX_TOTAL_FILE_FETCHES = 300;
const SAMPLE_FILES_PER_DIR = 5;
// Keeps the assembled prompt well inside Gemini 2.5 Flash's context window while still giving it
// a genuinely broad look at the repository, not just a handful of files.
const MAX_PROMPT_CONTENT_BYTES = 700_000;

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
  region: 'us-central1', secrets: [...GITHUB_APP_SECRETS, ...AI_ANALYZER_SECRETS], timeoutSeconds: 300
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
    // Sample across every non-noise directory (info.category may be null) so the AI analyzer gets
    // a genuinely broad look — the deterministic fallback simply ignores samples from directories
    // it doesn't classify.
    for (const [, info] of groupCandidateDirectories(treeResult.tree)) {
      for (const path of pickSampleFiles(info.files, SAMPLE_FILES_PER_DIR)) filesToFetch.add(path);
    }

    const fileContents = new Map();
    let fetches = 0, contentBytes = 0;
    for (const path of filesToFetch) {
      if (fetches >= MAX_TOTAL_FILE_FETCHES || contentBytes >= MAX_PROMPT_CONTENT_BYTES) break;
      fetches++;
      const content = await safeFetch(octokit, owner, repo, path, treeResult.sha);
      if (content != null) { fileContents.set(path, content); contentBytes += Buffer.byteLength(content, 'utf8'); }
    }

    let repoIR;
    try {
      repoIR = await analyzeRepositoryWithAI({ tree: treeResult.tree, truncated: treeResult.truncated, fileContents, meta: { owner, repo, branch } });
    } catch (aiErr) {
      // AI unavailable, misconfigured, or returned something unusable — the deterministic
      // heuristic analyzer is the safety net, never a hard failure.
      repoIR = analyzeRepository({ tree: treeResult.tree, truncated: treeResult.truncated, fileContents });
      repoIR.meta.aiAssisted = false;
      repoIR.meta.aiError = aiErr.message;
    }

    const graphIR = repoIRToGraphIR(repoIR, { owner, repo, sha: treeResult.sha });

    return {
      repoIR,
      graphIR: { nodes: graphIR.nodes, edges: graphIR.edges, groups: graphIR.groups, modules: graphIR.modules },
      defaultInclude: graphIR.defaultInclude,
      meta: { owner, repo, branch, sha: treeResult.sha, generatedAt: Date.now(), remaining: reservation.remaining, limit: reservation.limit, aiAssisted: !!repoIR.meta.aiAssisted }
    };
  } catch (err) {
    await releaseGithubAnalysis(uid);
    if (err instanceof HttpsError) throw err;
    throw new HttpsError('internal', 'Repository analysis failed. Try again shortly.');
  }
});
