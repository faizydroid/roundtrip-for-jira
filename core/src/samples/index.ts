// Hand-written sample descriptions. Names, addresses and media IDs are made up;
// nothing here comes from a real Jira site.

import type { Doc, Node } from '../model.ts';

export interface Sample {
  title: string;
  description: string;
  document: Doc;
}

const text = (value: string, marks?: Node[]): Node => (marks ? { type: 'text', text: value, marks } : { type: 'text', text: value });
const p = (...content: Node[]): Node => ({ type: 'paragraph', content });
const doc = (...content: Node[]): Doc => ({ type: 'doc', version: 1, content });
const li = (...content: Node[]): Node => ({ type: 'listItem', content });

const image: Node = {
  type: 'mediaSingle',
  attrs: { layout: 'center' },
  content: [
    {
      type: 'media',
      attrs: {
        type: 'file',
        id: '00000000-0000-4000-8000-00000000a001',
        collection: '',
        width: 480,
        height: 200,
        alt: 'login-error.png',
      },
    },
  ],
};

const mention: Node = {
  type: 'mention',
  attrs: { id: '712020:00000000-0000-4000-8000-000000000001', text: '@Alex Example', accessLevel: '' },
};

const emoji: Node = { type: 'emoji', attrs: { shortName: ':rocket:', id: '1f680', text: '🚀' } };

const status: Node = { type: 'status', attrs: { text: 'IN REVIEW', color: 'blue', localId: 'st-0001' } };

const date: Node = { type: 'date', attrs: { timestamp: '1796342400000' } };

const card: Node = { type: 'inlineCard', attrs: { url: 'https://example.com/specs/login' } };

const panel: Node = {
  type: 'panel',
  attrs: { panelType: 'info' },
  content: [p(text('Deploy only after '), text('QA sign-off', [{ type: 'strong' }]), text('.'))],
};

const expand: Node = {
  type: 'expand',
  attrs: { title: 'Server log' },
  content: [{ type: 'codeBlock', attrs: { language: 'text' }, content: [text('ERROR 401 at /login\nERROR 401 at /login')] }],
};

const tasks: Node = {
  type: 'taskList',
  attrs: { localId: 'tl-0001' },
  content: [
    { type: 'taskItem', attrs: { localId: 'ti-0001', state: 'DONE' }, content: [text('Reproduce the bug')] },
    { type: 'taskItem', attrs: { localId: 'ti-0002', state: 'TODO' }, content: [text('Write the fix')] },
  ],
};

const cell = (type: 'tableHeader' | 'tableCell', value: string): Node => ({ type, attrs: {}, content: [p(text(value))] });

const table: Node = {
  type: 'table',
  attrs: { isNumberColumnEnabled: false, layout: 'default', localId: 'tb-0001' },
  content: [
    { type: 'tableRow', content: [cell('tableHeader', 'Browser'), cell('tableHeader', 'Result')] },
    { type: 'tableRow', content: [cell('tableCell', 'Firefox'), cell('tableCell', 'Fails')] },
    { type: 'tableRow', content: [cell('tableCell', 'Chrome'), cell('tableCell', 'Works')] },
  ],
};

const code: Node = {
  type: 'codeBlock',
  attrs: { language: 'javascript' },
  content: [text("if (!session) {\n  return redirect('/login');\n}")],
};

const steps: Node = {
  type: 'orderedList',
  attrs: { order: 1 },
  content: [
    li(p(text('Open the login page.'))),
    li(p(text('Sign in with an expired password. The page shows this error:')), image),
    li(p(text('Nothing else happens.'))),
  ],
};

const nested: Node = {
  type: 'bulletList',
  content: [
    li(p(text('Frontend')), { type: 'orderedList', attrs: { order: 1 }, content: [li(p(text('Show the error'))), li(p(text('Keep the email field')))] }),
    li(p(text('Backend')), { type: 'bulletList', content: [li(p(text('Return '), text('401', [{ type: 'code' }]), text(' with a reason')))] }),
  ],
};

export const samples: Readonly<Record<string, Sample>> = {
  imageInList: {
    title: 'Image inside a list item',
    description: 'The case Atlassian\'s MCP connector drops (atlassian-mcp-server #311): a screenshot under step 2.',
    document: doc(p(text('Steps to reproduce:')), steps),
  },
  panel: {
    title: 'Info panel',
    description: 'A panel with bold text inside.',
    document: doc(p(text('Release note:')), panel),
  },
  mention: {
    title: 'Mention',
    description: 'A paragraph that mentions a teammate.',
    document: doc(p(text('Assigned to '), mention, text(' for review.'))),
  },
  status: {
    title: 'Status lozenge',
    description: 'A status inside text.',
    document: doc(p(text('Current state: '), status)),
  },
  expand: {
    title: 'Expand',
    description: 'A collapsed section with a code block inside.',
    document: doc(p(text('Details are below.')), expand),
  },
  taskList: {
    title: 'Task list',
    description: 'Action items, one done and one to do.',
    document: doc({ type: 'heading', attrs: { level: 3 }, content: [text('Checklist')] }, tasks),
  },
  table: {
    title: 'Table',
    description: 'A small results table.',
    document: doc(p(text('Tested on:')), table),
  },
  nestedLists: {
    title: 'Nested lists',
    description: 'Bullets with a numbered list and a bullet list inside.',
    document: doc(p(text('Work split:')), nested),
  },
  codeBlock: {
    title: 'Code block',
    description: 'JavaScript with a language set.',
    document: doc(p(text('The guard that fails:')), code),
  },
  emoji: {
    title: 'Emoji',
    description: 'An emoji at the end of a sentence.',
    document: doc(p(text('Ready to ship '), emoji)),
  },
  date: {
    title: 'Date',
    description: 'A due date.',
    document: doc(p(text('Due '), date, text('.'))),
  },
  inlineCard: {
    title: 'Smart link',
    description: 'An inline smart link to a spec.',
    document: doc(p(text('Spec: '), card)),
  },
  everything: {
    title: 'Everything at once',
    description: 'A realistic bug report that uses every kind above.',
    document: doc(
      { type: 'heading', attrs: { level: 2 }, content: [text('Login fails with an expired password')] },
      p(text('Reported by '), mention, text(' on '), date, text('. Status: '), status, text(' '), emoji),
      p(text('Spec: '), card, text('. See also '), text('the runbook', [{ type: 'link', attrs: { href: 'https://example.com/runbook' } }]), text('.')),
      steps,
      panel,
      nested,
      code,
      expand,
      table,
      tasks,
      { type: 'rule' },
      p(text('Notes: '), text('do not', [{ type: 'em' }]), text(' reset the account by hand.')),
    ),
  },
};
