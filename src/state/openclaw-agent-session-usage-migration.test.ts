import type { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { readExistingAgentSchemaMeta } from "./openclaw-agent-db-metadata.js";
import { getOpenClawAgentMigrationSchema } from "./openclaw-agent-schema-history.js";
import { assertOpenClawMigrationWitnessPreserved } from "./openclaw-migration-witness.js";
import {
  agentWitness,
  expectVersion,
  migrationFixture,
  row,
  rows,
  seedVersion,
} from "./schema-migration.test-support.js";

const tables = [
  "session_usage_sources",
  "session_usage_quarters",
  "session_usage_models",
  "session_usage_tools",
];
const fixture = migrationFixture({
  predecessor: 45,
  target: 46,
  scope: ["schema_meta", ...tables].toSorted(),
  admission: true,
  seed(database: DatabaseSync) {
    database.exec(getOpenClawAgentMigrationSchema(45));
    seedVersion(database, 45);
    database.exec(`INSERT INTO cache_entries (scope,key,blob,updated_at)
      VALUES ('unrelated','bytes',X'00FF01',1); ANALYZE;`);
  },
});

it.each(["commit", "rollback"])(
  "adds empty usage tables atomically without changing the reader floor (%s)",
  async (outcome) => {
    await fixture("session-usage.sqlite", async ({ database, migrate }) => {
      const before = agentWitness(database);
      await migrate(outcome);
      expectVersion(database, outcome === "commit" ? 46 : 45);
      expect(assertOpenClawMigrationWitnessPreserved(before, agentWitness(database))).toEqual({
        warnings: [],
      });
      const metadata = readExistingAgentSchemaMeta(database);
      expect(metadata?.minReader ?? metadata?.schemaVersion).toBe(45);
      for (const table of tables) {
        if (outcome === "rollback") {
          expect(
            row(database, "SELECT name FROM sqlite_schema WHERE name=?", table),
          ).toBeUndefined();
        } else {
          expect(rows(database, `SELECT * FROM ${table}`)).toEqual([]);
          expect(row(database, "SELECT strict FROM pragma_table_list WHERE name=?", table)).toEqual(
            { strict: 1 },
          );
        }
      }
      if (outcome === "commit") {
        expect(rows(database, "PRAGMA foreign_key_check")).toEqual([]);
        database.exec(`INSERT INTO session_usage_sources VALUES (1,'rollup','prices',1)`);
        expect(() =>
          database.exec(`INSERT INTO session_usage_sources VALUES (2,'rollup','prices',1)`),
        ).toThrow();
      }
    });
  },
);

it("restores a scoped v45 backup without reverting unrelated writes", async () => {
  await fixture(
    "session-usage-restore.sqlite",
    async ({ database, restore }) => {
      await restore(() => ({
        tables: rows(
          database,
          "SELECT name FROM sqlite_schema WHERE name LIKE 'session_usage_%' ORDER BY name",
        ),
        version: row(database, "PRAGMA user_version"),
        metadata: row(database, "SELECT schema_version FROM schema_meta"),
      }));
    },
    "state",
  );
});
