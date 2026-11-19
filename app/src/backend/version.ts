// Versions (design 4.2): "rt1:<issue ID>:<the 64 hex digits of the core library's fingerprint>".
// The ID, not the key, because a key changes when an issue moves to another project.

const VERSION = /^rt1:([1-9][0-9]{0,17}):([0-9a-f]{64})$/;

export interface Version {
  issueId: string;
  /** The fingerprint as the core library writes it: "sha256:<hex>". */
  fingerprint: string;
}

export function makeVersion(issueId: string, fingerprint: string): string {
  const hex = fingerprint.startsWith('sha256:') ? fingerprint.slice('sha256:'.length) : fingerprint;
  return `rt1:${issueId}:${hex}`;
}

export function parseVersion(value: string): Version | null {
  const match = VERSION.exec(value);
  if (!match) return null;
  return { issueId: match[1] as string, fingerprint: `sha256:${match[2] as string}` };
}
