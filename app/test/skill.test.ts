// The skill, the Roundtrip agent and the manifest, checked offline (design 11.4, requirement 13).

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { parse } from 'yaml';

const appFile = (path: string): URL => new URL(`../${path}`, import.meta.url);
const read = (path: string): string => readFileSync(appFile(path), 'utf8');

type Manifest = {
  modules: {
    'jira:issueAction': Array<{ key: string; resource: string; resolver: { function: string } }>;
    action: Array<{
    key: string;
    function: string;
    actionVerb: string;
    description: string;
    inputs: Record<string, { title: string; type: string; required: boolean; description: string }>;
  }>;
    'rovo:mcp': Array<{ key: string; name: string; tools: string[] }>;
    'rovo:skill': Array<{ key: string; source: { dir: string }; dependencies: { tools: string[] } }>;
    'rovo:agent': Array<{ key: string; name: string; description: string; icon: string; prompt: string; actions: string[]; skills: string[] }>;
    function: Array<{ key: string; handler: string }>;
  };
  resources: Array<{ key: string; path: string }>;
  permissions: { scopes: string[]; content?: { styles?: string[] }; external?: unknown };
  app: { runtime: { name: string } };
};

const manifest = parse(read('manifest.yml')) as Manifest;
const actionKeys = new Set(manifest.modules.action.map((a) => a.key));

function skillParts(text: string): { front: Record<string, unknown>; body: string } {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text.replace(/\r\n/g, '\n'));
  assert.ok(match, 'SKILL.md starts with YAML frontmatter');
  return { front: parse(match[1] as string) as Record<string, unknown>, body: match[2] as string };
}

describe('the skill', () => {
  const skill = manifest.modules['rovo:skill'][0];
  assert.ok(skill);
  const text = read(`${skill.source.dir}/SKILL.md`);
  const { front, body } = skillParts(text);

  test('its name matches its folder, and follows the naming rules', () => {
    const folder = skill.source.dir.split('/').pop();
    assert.equal(front['name'], folder);
    assert.match(String(front['name']), /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(String(front['name']).length <= 64);
  });

  test('its description is 50 to 1,024 characters', () => {
    const description = String(front['description']);
    assert.ok(description.length >= 50 && description.length <= 1024, `${description.length} characters`);
  });

  test('allowed-tools lists exactly the tools the manifest gives it, and each one exists', () => {
    const allowed = String(front['allowed-tools']).split(/\s+/).filter(Boolean).sort();
    assert.deepEqual(allowed, [...skill.dependencies.tools].sort());
    for (const tool of allowed) assert.ok(actionKeys.has(tool), tool);
  });

  test('the body is 500 lines or fewer, and names both tools', () => {
    assert.ok(body.split('\n').length <= 500);
    for (const tool of skill.dependencies.tools) assert.ok(body.includes(tool), tool);
  });

  test("Kiro's copy is identical", () => {
    const kiro = readFileSync(new URL('../../.kiro/skills/edit-jira-description/SKILL.md', import.meta.url));
    assert.ok(Buffer.compare(kiro, readFileSync(appFile(`${skill.source.dir}/SKILL.md`))) === 0, 'run: copy app/skills/edit-jira-description/SKILL.md to .kiro/skills/edit-jira-description/');
  });
});

describe('the Roundtrip agent', () => {
  const agent = manifest.modules['rovo:agent'][0];
  assert.ok(agent);

  test('its name and description fit the limits in the CLI schema', () => {
    assert.ok(agent.name.length <= 30);
    assert.ok(agent.description.length <= 255, `${agent.description.length} characters`);
  });

  test('it uses the skill and the two tools, and nothing else', () => {
    assert.deepEqual(agent.skills, manifest.modules['rovo:skill'].map((s) => s.key));
    assert.deepEqual([...agent.actions].sort(), [...actionKeys].sort());
  });

  test('its prompt and icon exist in the agent resource', () => {
    const resource = manifest.resources.find((r) => r.key === 'agent');
    assert.ok(resource);
    for (const ref of [agent.prompt, agent.icon]) {
      const match = /^resource:agent;(.+)$/.exec(ref);
      assert.ok(match, ref);
      assert.ok(existsSync(appFile(`${resource.path}/${match[1]}`)), ref);
    }
    const prompt = read('agent/prompt.md');
    assert.ok(prompt.includes('edit-jira-description'));
    assert.ok(prompt.includes('Save this change?'));
  });
});

describe('the manifest', () => {
  test('the MCP module exposes the two tools', () => {
    assert.deepEqual([...(manifest.modules['rovo:mcp'][0]?.tools ?? [])].sort(), [...actionKeys].sort());
    assert.ok((manifest.modules['rovo:mcp'][0]?.name.length ?? 99) <= 30);
  });

  test('the read tool is GET and the update tool is UPDATE, with a required boolean dryRun', () => {
    const read = manifest.modules.action.find((a) => a.key === 'read-description-markdown');
    const update = manifest.modules.action.find((a) => a.key === 'update-description-markdown');
    assert.equal(read?.actionVerb, 'GET');
    assert.equal(update?.actionVerb, 'UPDATE');
    const dryRun = update?.inputs['dryRun'];
    assert.equal(dryRun?.type, 'boolean');
    assert.equal(dryRun?.required, true);
    for (const name of ['issue', 'markdown', 'version']) assert.equal(update?.inputs[name]?.required, true, name);
    for (const action of manifest.modules.action) {
      assert.ok(action.description.includes('dryRun true'), `${action.key} tells agents to dry-run first`);
    }
  });

  test("each action's description fits the CLI schema's 255 characters", () => {
    for (const action of manifest.modules.action) {
      assert.ok(action.description.length <= 255, `${action.key}: ${action.description.length} characters`);
    }
  });

  test('only the two classic Jira scopes, no egress, and inline styles as the only content exception', () => {
    assert.deepEqual(manifest.permissions.scopes, ['read:jira-work', 'write:jira-work']);
    assert.equal(manifest.permissions.external, undefined);
    assert.deepEqual(manifest.permissions.content, { styles: ['unsafe-inline'] });
  });

  test('every function handler is exported by the backend', () => {
    const index = readFileSync(appFile('src/backend/index.ts'), 'utf8');
    for (const fn of manifest.modules.function) {
      const [file, name] = fn.handler.split('.');
      assert.equal(file, 'backend/index');
      assert.match(index, new RegExp(`export (const|function) ${name}\\b`), fn.handler);
    }
    const referenced = new Set([
      ...manifest.modules.action.map((a) => a.function),
      ...manifest.modules['jira:issueAction'].map((m) => m.resolver.function),
    ]);
    assert.deepEqual([...referenced].sort(), manifest.modules.function.map((f) => f.key).sort());
  });

  test('the runtime is Node 24', () => {
    assert.equal(manifest.app.runtime.name, 'nodejs24.x');
  });
});
