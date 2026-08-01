# MCP Server Layer

This directory wires all MCP tool handlers and resource endpoints to the server.

## Files

| File | Purpose |
|---|---|
| `server.ts` | `createMcpServer()` — factory that creates a fully-configured `McpServer` with all tools + resources registered |
| `resources.ts` | 6 read-only MCP resources exposing server data via URIs |

## Conventions

### Adding a new tool domain
1. Create `tools/<domain>/` with individual tool files
2. Add an `index.ts` barrel file that exports a single `register<Domain>Tools(server, deps)` function
3. Call it from `server.ts` `createMcpServer()`

Each tool file exports `register<Name>Tool(server, ...deps)`. The barrel aggregates them and passes only the dependencies each tool needs.

### Adding a new resource
1. Add a `register*Resources(server, deps)` function in `resources.ts`
2. Call it from `export function registerResources()`

Resources follow the MCP ResourceTemplate pattern. Use `server.registerResource()` for static URIs and `new ResourceTemplate(...)` for parameterized ones.

### Dependency injection
Tools and resources receive their dependencies through typed interfaces (e.g. `JobsToolDependencies`, `ResourceDependencies`). Application entry points (`src/index.ts`, `src/http-bridge.ts`) create all services at the top level and pass them into `createMcpServer()`; the server factory only distributes the provided dependencies to each tool and resource registration. No global state or singletons.
