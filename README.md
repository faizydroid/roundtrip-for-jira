# Roundtrip for Jira

Edit a Jira issue description as plain Markdown, by hand or with an AI agent, without losing images, panels, mentions or anything else Markdown can't show. Those parts are locked in the text, and every save is checked against what was there before. If a save would lose something, Roundtrip refuses it and shows what would have changed.

**Status:** in development (November 2026), for Atlassian Codegeist 2026 and Kiroween 2026. Built with [Kiro](https://kiro.dev).

## Why

- Jira Cloud has no plain-text editor. The request for one, [JRACLOUD-72631](https://jira.atlassian.com/browse/JRACLOUD-72631), has 1,789 votes.
- AI agents edit Jira all day. Atlassian's Rovo MCP server handles more than 5 million tool calls a day, and nearly a third of them are writes ([Atlassian](https://www.atlassian.com/blog/jira/mcp-enhancements)).
- Those edits can lose content without any warning. [docs/evidence.md](docs/evidence.md) shows a reproduction with Atlassian's own MCP connector.

## License

[MIT](LICENSE)
