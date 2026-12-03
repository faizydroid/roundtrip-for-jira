// The narration, one entry per scene. Every claim here is in the repo's check records or
// docs/evidence.md (product rule 4: honest claims only). Numbers were read on Dec 3, 2026.
//
// lead: seconds of picture before the voice starts. tail: seconds after it ends.

export interface SceneText {
  id: string;
  text: string;
  lead: number;
  tail: number;
}

export const SCRIPT: readonly SceneText[] = [
  {
    id: 'hook',
    lead: 1.2,
    tail: 0.7,
    text: "In 2019, Jira Cloud's new editor dropped wiki markup, the plain-text way to write a description. Almost eighteen hundred people have voted for a plain-text editor.",
  },
  {
    id: 'problem',
    lead: 0.6,
    tail: 0.9,
    text: "And now AI agents edit Jira too. They work in text, but a description holds things text can't show, like screenshots, panels and mentions. When we tested Atlassian's own MCP connector, one edit silently dropped an image from a list, and Jira deleted the attachment.",
  },
  {
    id: 'intro',
    lead: 0.8,
    tail: 0.8,
    text: 'This is Roundtrip for Jira. Edit a description as plain Markdown, by hand or with an AI agent, and Roundtrip refuses any save that would lose something.',
  },
  {
    id: 'locked',
    lead: 1.0,
    tail: 0.5,
    text: "Anything Markdown can't show is locked. The screenshot under step two becomes a card. You can move it, but you can't change it.",
  },
  {
    id: 'type',
    lead: 0.3,
    tail: 0.6,
    text: 'Everything else is plain text. As you type, the guard checks every change against the original, and shows you exactly what will change.',
  },
  {
    id: 'save',
    lead: 0.4,
    tail: 0.8,
    text: "When you save, Roundtrip builds Jira's own document format. Only the line you edited changes. The screenshot's data stays exactly as it was.",
  },
  {
    id: 'refuse',
    lead: 0.4,
    tail: 0.7,
    text: "Now let's do what a careless agent might, and drop the screenshot. The guard refuses to save. It says what's missing, and where it was. One undo brings it back.",
  },
  {
    id: 'breadth',
    lead: 0.4,
    tail: 0.8,
    text: 'Mentions, dates, statuses, panels, tables and task lists are all locked the same way. Underneath, each one is a token in the Markdown, so an agent can work with it too.',
  },
  {
    id: 'app',
    lead: 0.7,
    tail: 1.2,
    text: 'The same guard is built into a Forge app for Jira: Edit as Markdown in the issue menu, two MCP tools for AI agents, a skill that teaches them the safe routine, and a Rovo agent that uses it.',
  },
  {
    id: 'kiro',
    lead: 0.6,
    tail: 0.9,
    text: 'We built it with Kiro, from three specs and a set of steering rules. A hook runs all 285 tests after every task, and property tests on thousands of generated documents caught bugs that example tests missed.',
  },
  {
    // The tail holds the finished "Try it" panel (address, notes and QR code) long enough to
    // read before the end card.
    id: 'cta',
    lead: 0.6,
    tail: 2.4,
    text: 'Try it in your browser. No account needed.',
  },
  {
    id: 'endcard',
    lead: 0.5,
    tail: 3.2,
    text: 'Roundtrip for Jira. Plain text is back, safely.',
  },
];
