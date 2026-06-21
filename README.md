# Whiteboard

Whiteboard is a folder-scoped visual Markdown note board for Obsidian-style vaults. A `*.whiteboard.md` file is the entry point, each note card is a normal Markdown file, and board state stays visible in the whiteboard Markdown file.

Current implementation notes live in [docs/](./docs/README.md), with ongoing progress tracked in [docs/current-focus.md](./docs/current-focus.md).

## Development

```bash
npm install
npm run build
npm run install-test-vault
```

The test-vault installer creates a symbolic link from this repository into:

```text
/Users/toby/Test Vault/.obsidian/plugins/obsidian-whiteboard
```

Build output is written to `main.js` at the repository root, where the symlinked development plugin expects it.
