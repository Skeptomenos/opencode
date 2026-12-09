export * as SessionSearch from "./session-search.js"

import { Schema } from "effect"
import { NonNegativeInt, optional } from "./schema.js"
import { Session } from "./session.js"
import { SessionMessage } from "./session-message.js"

export const SessionSummary = Schema.Struct({
  sessionID: Session.ID,
  title: Schema.String,
  directory: Schema.String,
  created: Schema.String,
  updated: Schema.String,
  parentID: Session.ID.pipe(optional),
}).annotate({ identifier: "SessionSearch.SessionSummary" })
export type SessionSummary = typeof SessionSummary.Type

export const Match = Schema.Struct({
  messageID: SessionMessage.ID.pipe(optional),
  type: Schema.String,
  time: Schema.String,
  snippet: Schema.String,
}).annotate({ identifier: "SessionSearch.Match" })
export type Match = typeof Match.Type

export const SearchResult = Schema.Struct({
  ...SessionSummary.fields,
  matches: Schema.Array(Match),
}).annotate({ identifier: "SessionSearch.SearchResult" })
export type SearchResult = typeof SearchResult.Type

export const SearchOutput = Schema.Struct({
  next: Schema.NullOr(NonNegativeInt).pipe(optional),
  results: Schema.Array(SearchResult).pipe(optional),
  sessions: Schema.Array(SessionSummary).pipe(optional),
}).annotate({ identifier: "SessionSearch.SearchOutput" })
export type SearchOutput = typeof SearchOutput.Type
