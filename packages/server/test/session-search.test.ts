import { expect } from "bun:test"
import { Database } from "@opencode/core/database/database"
import { SessionMessage } from "@opencode/core/session/message"
import { SessionSearchIndex } from "@opencode/core/session/search-index"
import { SessionMessageTable } from "@opencode/core/session/sql"
import { Session } from "@opencode/schema/session"
import { SessionSearch } from "@opencode/schema/session-search"
import { Context, DateTime, Effect, Schema } from "effect"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

const SessionResponse = Schema.Struct({ data: Schema.toEncoded(Session.Info) })
const SearchResponse = Schema.Struct({ data: Schema.toEncoded(SessionSearch.SearchOutput) })
const encodeMessage = Schema.encodeSync(SessionMessage.Info)

it.live("searches sessions over HTTP with snippets, message IDs, and filters", () =>
  Effect.gen(function* () {
    const { handler, context } = yield* ServerFetch.makeWithContext({
      app: { version: "test" },
      database: { path: ":memory:" },
      fs: { filewatcher: false },
    })
    const db = Context.get(context, Database.Service).db

    const createSession = (body: unknown) =>
      Effect.promise(async () => {
        const response = await handler(
          new Request("http://opencode.local/api/session", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
        )
        expect(response.status).toBe(200)
        return Schema.decodeUnknownSync(SessionResponse)(await response.json()).data
      })

    const active = yield* createSession({ title: "Billing rollout", location: { directory: "/repo/billing" } })
    const archived = yield* createSession({ title: "Legacy rollout", location: { directory: "/repo/legacy" } })
    const child = yield* createSession({ parentID: active.id, title: "Billing helper" })

    const archiveResponse = yield* Effect.promise(() =>
      handler(
        new Request(`http://opencode.local/api/session/${archived.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ archived: true }),
        }),
      ),
    )
    expect(archiveResponse.status).toBe(204)

    const now = Date.now()
    const insertUserMessage = (sessionID: string, id: string, text: string, seq: number) => {
      const msg = SessionMessage.User.make({
        id: SessionMessage.ID.make(id),
        type: "user",
        text,
        time: { created: DateTime.makeUnsafe(now + seq * 1000) },
      })
      const { id: _, type, ...data } = encodeMessage(msg)
      return db
        .insert(SessionMessageTable)
        .values({
          id: msg.id,
          session_id: Session.ID.make(sessionID),
          type,
          seq,
          time_created: now + seq * 1000,
          time_updated: now + seq * 1000,
          data,
        })
        .run()
        .pipe(Effect.orDie)
    }

    yield* insertUserMessage(active.id, "msg_search_active", "Investigate stripe webhook timeout in billing", 1)
    yield* insertUserMessage(archived.id, "msg_search_archived", "Investigate stripe webhook retry in legacy", 1)
    yield* insertUserMessage(child.id, "msg_search_child", "Subagent checked stripe webhook logs", 1)

    yield* SessionSearchIndex.ensure(db)
    while (!(yield* SessionSearchIndex.buildChunk(db)).done) {}

    const search = (params: Record<string, string>) =>
      Effect.promise(async () => {
        const url = new URL("http://opencode.local/api/session/search")
        for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
        const response = await handler(new Request(url))
        expect(response.status).toBe(200)
        return Schema.decodeUnknownSync(SearchResponse)(await response.json()).data
      })

    // Full-text search returns ranked sessions with snippets and messageIDs.
    const allHits = yield* search({ query: "stripe webhook" })
    expect(allHits.results?.map((item) => item.sessionID).toSorted()).toEqual(
      [active.id, archived.id, child.id].toSorted(),
    )
    const activeHit = allHits.results?.find((item) => item.sessionID === active.id)
    expect(activeHit?.matches[0]).toMatchObject({
      messageID: "msg_search_active",
      type: "user",
    })
    expect(activeHit?.matches[0]?.snippet).toContain("stripe webhook")

    // Archive filter matches session.list semantics (false = non-archived only, true = archived only).
    const activeOnly = yield* search({ query: "stripe webhook", archived: "false", subagents: "false" })
    expect(activeOnly.results?.map((item) => item.sessionID)).toEqual([active.id])

    const archivedOnly = yield* search({ query: "stripe webhook", archived: "true" })
    expect(archivedOnly.results?.map((item) => item.sessionID)).toEqual([archived.id])

    // Directory and sessionID filters narrow results.
    const byDir = yield* search({ query: "stripe webhook", directory: "/repo/billing", subagents: "false" })
    expect(byDir.results?.map((item) => item.sessionID)).toEqual([active.id])

    const bySession = yield* search({ query: "stripe webhook", sessionID: child.id })
    expect(bySession.results?.map((item) => item.sessionID)).toEqual([child.id])

    // Empty query lists sessions with limit/offset pagination and respects archived/subagents.
    const page1 = yield* search({ limit: "1", offset: "0", archived: "false" })
    expect(page1.sessions).toHaveLength(1)
    expect(page1.sessions?.[0]?.sessionID).toBe(active.id)
    expect(page1.next).toBeNull()

    // Static /api/session/search does not shadow GET /api/session/:sessionID.
    const getResponse = yield* Effect.promise(() =>
      handler(new Request(`http://opencode.local/api/session/${active.id}`)),
    )
    expect(getResponse.status).toBe(200)
  }).pipe(Effect.scoped),
)

it.live("returns 503 when the session search index is unavailable", () =>
  Effect.gen(function* () {
    const handler = yield* ServerFetch.make({
      app: { version: "test" },
      database: { path: ":memory:" },
      fs: { filewatcher: false },
    })
    const response = yield* Effect.promise(() =>
      handler(new Request("http://opencode.local/api/session/search?query=missing")),
    )
    expect(response.status).toBe(503)
  }).pipe(Effect.scoped),
)
