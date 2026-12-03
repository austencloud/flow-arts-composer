import { describe, expect, it } from "vitest";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import Dexie from "dexie";
import { reopenCleanlyAfterCloseMidOpen } from "./tka-database";

// WebKit can close a database while it is still opening (site data removed).
// Without the guard, Dexie's next open reuses a ready promise that already
// resolved, and every read made during that open loops in microtasks forever.

let count = 0;

function databaseClosedWhileOpening(): Dexie {
  const factory = new IDBFactory();
  const nativeOpen = factory.open.bind(factory);
  let closedOnce = false;
  factory.open = ((name: string, version?: number) => {
    const request = nativeOpen(name, version);
    request.addEventListener("success", () => {
      if (closedOnce) return;
      closedOnce = true;
      // Dexie sets onclose inside its own success handler; close after it.
      queueMicrotask(() => {
        const connection = request.result;
        connection.close();
        connection.onclose?.(new Event("close"));
      });
    });
    return request;
  }) as IDBFactory["open"];
  const database = new Dexie(`close-mid-open-${++count}`, {
    indexedDB: factory,
    IDBKeyRange,
  });
  database.version(1).stores({ rows: "id" });
  return database;
}

/** Resolves with the read's outcome, or "hung" if microtasks never let go. */
async function readOrHang(database: Dexie): Promise<string> {
  const read = database
    .table("rows")
    .get("missing")
    .then(
      (row) => `read ${String(row)}`,
      (error: Error) => `rejected ${error.name}`
    );
  const hung = new Promise<string>((resolve) =>
    setTimeout(() => resolve("hung"), 1000)
  );
  return Promise.race([read, hung]);
}

describe("reopenCleanlyAfterCloseMidOpen", () => {
  it("lets the database reopen after a close that arrives mid-open", async () => {
    const database = databaseClosedWhileOpening();
    reopenCleanlyAfterCloseMidOpen(database);

    await database.open().catch(() => {});
    expect(database.isOpen()).toBe(false);

    const reopened = database.open().then(() => "open");
    expect(await readOrHang(database)).toBe("read undefined");
    expect(await reopened).toBe("open");
    database.close();
  });
});
