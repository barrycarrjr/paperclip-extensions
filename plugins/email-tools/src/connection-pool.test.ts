/**
 * Tests for the shared per-mailbox connection and its deadline.
 *
 * The case behind them: a burst of requests on one mailbox piled up behind a
 * request that never finished. With no limit in the pool, every later request
 * (each inbox refresh, each "mark read") waited behind it and timed out at the
 * host, and the mailbox stayed broken until the plugin restarted.
 */
import { test } from "node:test";
import { strict as assert } from "node:assert";
import type { ImapFlow } from "imapflow";
import { ActionConnectionPool, ActionTimeoutError } from "./connection-pool.js";
import type { MailboxRuntime } from "./imap.js";

const RT = { key: "sales" } as MailboxRuntime;
const DEADLINE = 60;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * A stand-in connection. `hang()` is an IMAP command that never answers; it
 * fails only when the connection is closed, `failDelayMs` later, the way a real
 * command fails some time after its socket is cut.
 */
class FakeClient {
  usable = true;
  closed = false;
  private waiting: Array<() => void> = [];
  constructor(
    readonly id: number,
    private failDelayMs = 0,
  ) {}
  hang(): Promise<never> {
    return new Promise((_, reject) => {
      this.waiting.push(() => setTimeout(() => reject(new Error("Connection closed")), this.failDelayMs));
    });
  }
  close(): void {
    this.usable = false;
    this.closed = true;
    for (const fail of this.waiting.splice(0)) fail();
  }
  async logout(): Promise<void> {
    this.close();
  }
}

function poolWithFakes(opts: { failDelayMs?: number; openDelayMs?: (n: number) => number } = {}) {
  const opened: FakeClient[] = [];
  const pool = new ActionConnectionPool({
    deadlineMs: DEADLINE,
    open: async () => {
      const client = new FakeClient(opened.length + 1, opts.failDelayMs);
      const delay = opts.openDelayMs?.(opened.length + 1) ?? 0;
      opened.push(client);
      if (delay > 0) await sleep(delay);
      return client as unknown as ImapFlow;
    },
  });
  return { pool, opened };
}

const idOf = (c: ImapFlow) => (c as unknown as FakeClient).id;

test("calls on one mailbox share one connection and run in order", async () => {
  const { pool, opened } = poolWithFakes();
  const order: number[] = [];
  const results = await Promise.all(
    [1, 2, 3].map((n) =>
      pool.run(RT, async (c) => {
        await sleep(2);
        order.push(n);
        return idOf(c);
      }),
    ),
  );
  assert.deepEqual(order, [1, 2, 3]);
  assert.deepEqual(results, [1, 1, 1]);
  assert.equal(opened.length, 1);
});

test("a call that never answers is cut at the deadline and the next call gets a new connection", async () => {
  const { pool, opened } = poolWithFakes();
  const started = Date.now();
  await assert.rejects(
    pool.run(RT, (c) => (c as unknown as FakeClient).hang()),
    (err: unknown) => err instanceof ActionTimeoutError && /did not answer within/.test(err.message),
  );
  assert.ok(Date.now() - started < DEADLINE * 4, "rejected near the deadline, not later");
  assert.equal(opened[0]!.closed, true, "the stuck connection was closed");

  const next = await pool.run(RT, async (c) => idOf(c));
  assert.equal(next, 2, "a fresh connection, not the stuck one");
});

test("calls waiting behind a stuck call get their turn once it is cut", async () => {
  const { pool } = poolWithFakes();
  const ran: string[] = [];
  const stuck = pool.run(RT, (c) => (c as unknown as FakeClient).hang());
  await sleep(5);
  const queued = ["refresh", "mark-read"].map((name) =>
    pool.run(RT, async (c) => {
      ran.push(name);
      return idOf(c);
    }),
  );
  const [first, ...rest] = await Promise.allSettled([stuck, ...queued]);
  assert.equal(first!.status, "rejected");
  assert.deepEqual(
    rest.map((o) => (o.status === "fulfilled" ? o.value : "rejected")),
    [2, 2],
    "both ran, on the new connection",
  );
  assert.deepEqual(ran, ["refresh", "mark-read"]);
});

test("a call whose deadline passes while it waits in line is skipped, not run late", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { pool } = poolWithFakes();
  const ran: string[] = [];
  const stuck = pool.run(RT, (c) => (c as unknown as FakeClient).hang());
  const waiting = pool.run(RT, async () => {
    ran.push("mark-read");
    return "done";
  });
  const settled = Promise.allSettled([stuck, waiting]);
  await new Promise((resolve) => setImmediate(resolve)); // let the first call reach its connection
  // Both deadlines fall due together, as in a burst of clicks that all time
  // out at once: the waiting call expires before its turn comes.
  t.mock.timers.tick(DEADLINE);
  const [, second] = await settled;
  assert.equal(second!.status, "rejected");
  assert.match(String((second as PromiseRejectedResult).reason?.message), /still busy with earlier requests/);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(ran, [], "the expired call never ran");
  t.mock.timers.reset();
  assert.equal(await pool.run(RT, async () => "ok"), "ok", "the mailbox works again afterwards");
});

test("work that ignores the closed connection still cannot hold up the mailbox", async () => {
  const { pool } = poolWithFakes();
  await assert.rejects(pool.run(RT, () => new Promise<never>(() => {})), ActionTimeoutError);
  const started = Date.now();
  assert.equal(await pool.run(RT, async (c) => idOf(c)), 2);
  assert.ok(Date.now() - started < DEADLINE, "the next call did not wait behind the abandoned one");
});

test("a late failure from the cut connection does not throw away the next caller's connection", async () => {
  // The stuck command fails 30 ms after its connection is cut, by which time
  // the next call has already opened connection 2.
  const { pool, opened } = poolWithFakes({ failDelayMs: 30 });
  await assert.rejects(pool.run(RT, (c) => (c as unknown as FakeClient).hang()), ActionTimeoutError);
  assert.equal(await pool.run(RT, async (c) => idOf(c)), 2);
  await sleep(50);
  assert.equal(await pool.run(RT, async (c) => idOf(c)), 2, "connection 2 is still the one in use");
  assert.equal(opened.length, 2);
});

test("a connection that takes too long to open is reported plainly and not kept", async () => {
  const { pool, opened } = poolWithFakes({ openDelayMs: (n) => (n === 1 ? DEADLINE * 2 : 0) });
  await assert.rejects(
    pool.run(RT, async () => "never"),
    (err: unknown) => err instanceof ActionTimeoutError && /Could not connect to mailbox/.test(err.message),
  );
  await sleep(DEADLINE * 2);
  assert.equal(opened[0]!.closed, true, "the late connection was closed, not left open");
  assert.equal(await pool.run(RT, async (c) => idOf(c)), 2);
});

test("an ordinary IMAP error passes through and keeps the connection", async () => {
  const { pool, opened } = poolWithFakes();
  await assert.rejects(
    pool.run(RT, async () => {
      throw new Error("Mailbox doesn't exist");
    }),
    /Mailbox doesn't exist/,
  );
  assert.equal(await pool.run(RT, async (c) => idOf(c)), 1);
  assert.equal(opened.length, 1);
});

test("a longer deadline for one call lets slow background work finish", async () => {
  const { pool } = poolWithFakes();
  const result = await pool.run(
    RT,
    async () => {
      await sleep(DEADLINE * 2);
      return "woken";
    },
    { deadlineMs: DEADLINE * 5 },
  );
  assert.equal(result, "woken");
});
