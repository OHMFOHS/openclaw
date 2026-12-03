import { extractSqliteTableSchema } from "../infra/sqlite-schema-sql.js";
import { OPENCLAW_AGENT_SCHEMA_SQL } from "./openclaw-agent-schema.js";

export { AGENT_SESSION_USAGE_TABLES_SCHEMA_VERSION } from "./openclaw-schema-versions.js";

export const AGENT_SESSION_USAGE_TABLES_SQL = extractSqliteTableSchema(
  OPENCLAW_AGENT_SCHEMA_SQL,
  "session_usage_sources",
  { endMarker: "-- END SESSION USAGE TABLES", includeEndMarker: false },
);

export function withoutAgentSessionUsageTables(schema: string): string {
  return schema.replace(
    `-- Report usage per transcript source in quarter-hour rows, written with its rollup.\n${AGENT_SESSION_USAGE_TABLES_SQL}-- END SESSION USAGE TABLES\n\n`,
    "",
  );
}

const postgresObjects =
  /CREATE TABLE "session_usage_(?:sources|quarters|models|tools)" \([\s\S]*?\n\);|ALTER TABLE "session_usage_(?:quarters|models|tools)"[^;]+;/gu;

export function withoutAgentPostgresSessionUsageTables(schema: string): string {
  return schema.replace(new RegExp(`(?:${postgresObjects.source})\\n\\n`, "gu"), "");
}

export function agentSessionUsageTablesPostgresMigration(schema: string): string {
  const objects = schema.match(postgresObjects);
  if (objects?.length !== 7) {
    throw new Error("Agent session usage tables or foreign keys are missing");
  }
  return objects.join("\n\n");
}
