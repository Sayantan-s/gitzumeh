import type { ConsentScope } from '../generated/prisma/enums.js';

/**
 * The published AI processing policy. Changing what is sent to the provider, the
 * provider itself, or retention means a new version, and every consent must be
 * granted again under it.
 */
export const CONSENT_POLICY = {
  version: '2026-11',
  provider: 'Google Gemini API',
  summary:
    'DevTrack sends minimized, secret-redacted excerpts of pull request diffs and metadata to the Google Gemini API to explain what was implemented. Full repositories, tokens and unredacted secrets are never sent. Prompts and diffs are not stored by DevTrack after analysis.',
  scopes: {
    PR_DIFF_ANALYSIS:
      'Analyze redacted code-change excerpts from pull requests you authored.',
    PR_METADATA_ANALYSIS:
      'Analyze pull request titles, descriptions, file names and commit messages, without code.',
    JOURNAL_GENERATION:
      'Generate work-journal summaries from your activity and validated analyses.',
    RESUME_GENERATION:
      'Generate resume bullets from your approved achievements.',
  } satisfies Record<ConsentScope, string>,
  retention:
    'Derived analyses are stored until you delete them, revoke consent (if configured to delete on revocation), or delete your workspace. The provider processes requests under its API data terms; DevTrack does not assume zero data retention.',
} as const;
