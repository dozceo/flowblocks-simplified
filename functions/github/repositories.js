import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getInstallationOctokit, GITHUB_APP_SECRETS } from './app.js';
import { getOwnedInstallation } from './installations.js';

function mapGithubError(err) {
  const status = err?.status;
  if (status === 401 || status === 403) return new HttpsError('permission-denied', 'FlowBlocks no longer has access to that repository on GitHub.');
  if (status === 404) return new HttpsError('not-found', 'That repository could not be found — it may have been renamed, transferred, or deleted.');
  if (status === 429) return new HttpsError('resource-exhausted', 'GitHub API rate limit reached. Try again in a few minutes.');
  return new HttpsError('unavailable', 'Could not reach GitHub right now.');
}

export const githubListRepositories = onCall({ region: 'us-central1', secrets: GITHUB_APP_SECRETS }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const { installationId } = request.data || {};
  if (!installationId) throw new HttpsError('invalid-argument', 'installationId is required.');
  await getOwnedInstallation(request.auth.uid, installationId);
  try {
    const octokit = getInstallationOctokit(installationId);
    const repos = await octokit.paginate(octokit.rest.apps.listReposAccessibleToInstallation, { per_page: 100 });
    return {
      repositories: repos.map((r) => ({
        id: r.id, owner: r.owner.login, name: r.name, fullName: r.full_name,
        private: r.private, language: r.language || null, defaultBranch: r.default_branch,
        updatedAt: r.updated_at, htmlUrl: r.html_url
      }))
    };
  } catch (err) { throw mapGithubError(err); }
});

export const githubListBranches = onCall({ region: 'us-central1', secrets: GITHUB_APP_SECRETS }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const { installationId, owner, repo } = request.data || {};
  if (!installationId || !owner || !repo) throw new HttpsError('invalid-argument', 'installationId, owner and repo are required.');
  await getOwnedInstallation(request.auth.uid, installationId);
  try {
    const octokit = getInstallationOctokit(installationId);
    const [{ data: repoInfo }, branches] = await Promise.all([
      octokit.rest.repos.get({ owner, repo }),
      octokit.paginate(octokit.rest.repos.listBranches, { owner, repo, per_page: 100 })
    ]);
    return {
      defaultBranch: repoInfo.default_branch,
      branches: branches.map((b) => ({ name: b.name, protected: !!b.protected, isDefault: b.name === repoInfo.default_branch }))
    };
  } catch (err) { throw mapGithubError(err); }
});
