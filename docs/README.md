# Whiteboard Plugin Docs

This directory is split by purpose so the active work log does not turn into a giant spec.

Docs status updated: 2026-06-21

## Start here

- [Current Focus](./current-focus.md): the single progress record for current implementation work, open issues, and next steps.
- [Plugin Spec](./whiteboard-plugin-spec.md): short product and v1 summary.

## Reference docs

- [Product and Research](./product-and-research.md): product thesis, principles, and lessons from related Obsidian tools.
- [Data Model and Storage](./data-model-and-storage.md): folder model, Markdown format, layout JSON, persistence rules, and compatibility notes.
- [UX and Commands](./ux-and-commands.md): card UX, canvas behavior, menus, settings, and command inventory.
- [Implementation Roadmap](./implementation-roadmap.md): architecture, implemented scope, remaining v1 work, milestones, and risks.

Current implementation highlights:

- Whiteboards are custom views for `.whiteboard.md` files with source Markdown fallback.
- Cards mount embedded Obsidian Markdown views and support Live Preview or Source mode.
- Explicit edges and inferred note links are separate visual layers.
- Canvas, card, edge, and note-link defaults are exposed in plugin settings with live previews.
- Board state remains visible in `.whiteboard.md`; reusable card defaults may live in note frontmatter.

## Maintenance rules

- Keep ongoing progress updates in [Current Focus](./current-focus.md) only.
- Keep stable decisions in the topic file where they belong.
- Keep [Plugin Spec](./whiteboard-plugin-spec.md) short. It is an entry point, not the full working log.
- When an implementation changes behavior, update the relevant reference doc and add a short note to the current focus file.
