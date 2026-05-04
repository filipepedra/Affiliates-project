# cmux-tools attribution

This project-local Pi extension vendors portions of the MIT-licensed `@e9n/pi-cmux` package by Espen Nilsen:

- `client.ts`
- `logger.ts`
- `tools.ts`

The local `index.ts` intentionally registers only the cmux agent tools and pane shortcut. Sidebar status and notifications are handled separately by `@siddr/pi-cmux-status`.
