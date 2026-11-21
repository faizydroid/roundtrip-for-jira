// The page's claims, links and sources (design 10, requirement 9). No DOM, so the offline tests check
// it, and vite.config.ts uses repoUrlFrom to read the repo's address from the build's environment.

const REPO_URL = /^https:\/\/github\.com\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/([A-Za-z0-9._-]{1,100})$/;

/**
 * The repo's address: ROUNDTRIP_REPO_URL, or GitHub Actions' GITHUB_SERVER_URL and GITHUB_REPOSITORY.
 * Only https://github.com/<owner>/<repo> counts. Anything else gives null, and the page then names
 * files as text instead of linking them.
 */
export function repoUrlFrom(env: Readonly<Record<string, string | undefined>>): string | null {
  const fromActions = env['GITHUB_SERVER_URL'] && env['GITHUB_REPOSITORY'] ? `${env['GITHUB_SERVER_URL']}/${env['GITHUB_REPOSITORY']}` : undefined;
  const candidate = (env['ROUNDTRIP_REPO_URL'] ?? fromActions)?.trim();
  if (candidate === undefined) return null;
  const match = REPO_URL.exec(candidate);
  if (!match || match[1] === '.' || match[1] === '..') return null;
  return candidate;
}

export interface Links {
  repo: string;
  /** A file in the repo, on GitHub. */
  file(path: string): string;
  /** A folder in the repo, on GitHub. */
  folder(path: string): string;
  /** The README's install steps for the Jira app. */
  install: string;
}

export function links(repoUrl: string): Links {
  return {
    repo: repoUrl,
    file: (path) => `${repoUrl}/blob/main/${path}`,
    folder: (path) => `${repoUrl}/tree/main/${path}`,
    install: `${repoUrl}#install-for-judges-and-testers`,
  };
}

export const JRACLOUD_72631 = 'https://jira.atlassian.com/browse/JRACLOUD-72631';
export const ISSUE_311 = 'https://github.com/atlassian/atlassian-mcp-server/issues/311';

export interface Source {
  label: string;
  /** Null when the page doesn't know the repo's address. `path` then names the file. */
  href: string | null;
  path?: string;
}

export interface Claim {
  id: string;
  text: string;
  sources: Source[];
}

function inRepo(repo: Links | null, path: string, label: string, folder = false): Source {
  return { label, href: repo ? (folder ? repo.folder(path) : repo.file(path)) : null, path };
}

/** What the page says under "Why this exists", each with its sources (requirement 9.2, 9.3). */
export function reasons(repo: Links | null): Claim[] {
  return [
    {
      id: 'request',
      text: 'Jira Cloud has no plain-text editor. The request for one, JRACLOUD-72631, had 1,789 votes on Nov 18, 2026.',
      sources: [{ label: 'JRACLOUD-72631', href: JRACLOUD_72631 }],
    },
    {
      id: 'agents',
      text: "AI agents edit Jira too. On Nov 18, 2026, an edit through Atlassian's own MCP connector dropped an image inside a list item, and Jira deleted the attachment.",
      sources: [inRepo(repo, 'docs/evidence.md', 'The reproduction'), { label: 'atlassian-mcp-server #311', href: ISSUE_311 }],
    },
    {
      id: 'tests',
      text: "The core library's property tests generate thousands of documents. For each one, a round trip with no edit gave back the same document, and every edit that touched a locked part was refused.",
      sources: [inRepo(repo, 'docs/checks/core-2026-11-19.md', "The core library's check record")],
    },
  ];
}

/** The page's opening claim (requirement 9.1), with the code it's about. */
export function sameCode(repo: Links | null): Claim {
  return {
    id: 'same-code',
    text: 'This page runs the same guard and editor as the Jira app, here in your browser.',
    sources: [inRepo(repo, 'core', 'The guard', true), inRepo(repo, 'editor', 'The editor', true)],
  };
}

/** How the page was built (requirement 9.4). */
export function builtWithKiro(repo: Links | null): Claim {
  return {
    id: 'kiro',
    text: "Built with Kiro. The specs, steering and hooks are in the repo's .kiro folder.",
    sources: [inRepo(repo, '.kiro', 'The .kiro folder', true)],
  };
}
