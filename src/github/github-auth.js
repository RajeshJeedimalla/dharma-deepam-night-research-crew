export function getGitHubToken(env = process.env) {
  const token = env.DHARMA_GITHUB_TOKEN?.trim();

  if (!token) {
    throw new Error(
      'GitHub authentication failed: DHARMA_GITHUB_TOKEN is not configured.'
    );
  }

  return token;
}