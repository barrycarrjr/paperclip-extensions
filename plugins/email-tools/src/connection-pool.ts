import type { ImapFlow } from "imapflow";
import { openConnection, safeLogout, type MailboxRuntime } from "./imap.js";

/**
 * How long one piece of work may take on a mailbox's shared connection,
 * counted from the moment it asks for the connection, so time spent waiting
 * in line counts too.
 *
 * Everything that uses the pool is answering a call from the Paperclip host
 * (a UI data request, a UI action, or an agent tool), and the host gives up on
 * those after 30 seconds. Work still running after that is work nobody is
 * waiting for. The limit sits a little under the host's so the caller gets
 * this pool's plain error instead of the host's generic "RPC call timed out".
 */
export const ACTION_DEADLINE_MS = 28_000;

/**
 * The limit for work nobody is waiting on through the host: the snooze wake-up
 * job and the "mark the original answered" step that finishes after a send has
 * already reported back. They are not under the host's 30 seconds, and
 * cutting them short can leave half-done work (a woken message still marked
 * read), so they get longer. They still get a limit, so a stuck connection
 * cannot hold up the mailbox for good.
 */
export const BACKGROUND_DEADLINE_MS = 120_000;

/** Thrown when work on the shared connection runs past its deadline. */
export class ActionTimeoutError extends Error {
  readonly code = "IMAP_ACTION_TIMEOUT";
  constructor(message: string) {
    super(message);
    this.name = "ActionTimeoutError";
  }
}

// Serializes async work: callers queue behind each other on a single
// connection instead of racing to open N simultaneous connections.
class AsyncMutex {
  private tail: Promise<void> = Promise.resolve();

  run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.tail.then(fn);
    // Swallow rejection on the tail so a failed call doesn't block the queue.
    this.tail = next.then(
      () => {},
      () => {},
    );
    return next;
  }
}

interface PoolEntry {
  client: ImapFlow | null;
  runtime: MailboxRuntime;
  mutex: AsyncMutex;
}

export interface ActionConnectionPoolOptions {
  /** Defaults to {@link ACTION_DEADLINE_MS}. */
  deadlineMs?: number;
  /** Opens a connection. Defaults to `openConnection`; tests pass a fake. */
  open?: (rt: MailboxRuntime) => Promise<ImapFlow>;
}

/**
 * Cut a connection at once, without the LOGOUT round trip: a connection that
 * stopped answering would never answer the LOGOUT either.
 */
function closeNow(client: ImapFlow): void {
  try {
    client.close();
  } catch {
    // already closed
  }
}

// One persistent ImapFlow connection per mailbox. All callers for the same
// mailbox serialize through a single connection, eliminating the Gmail
// per-account connection-rate limit that causes 502s on rapid UI actions.
//
// Because callers wait in one line, a single stuck call used to hold up the
// whole mailbox: with no limit of its own, every later request (each inbox
// refresh, each "mark read") queued behind it and timed out at the host, while
// the pool kept running every one of them long after the callers had gone.
// Each call now has a deadline. A call still waiting when its deadline passes
// is dropped without running. A call still running is abandoned, and its
// connection is cut so the stuck IMAP command fails and the next caller gets
// a fresh connection.
export class ActionConnectionPool {
  private entries = new Map<string, PoolEntry>();
  private readonly deadlineMs: number;
  private readonly open: (rt: MailboxRuntime) => Promise<ImapFlow>;

  constructor(options: ActionConnectionPoolOptions = {}) {
    this.deadlineMs = options.deadlineMs ?? ACTION_DEADLINE_MS;
    this.open = options.open ?? ((rt) => openConnection(rt));
  }

  private getEntry(rt: MailboxRuntime): PoolEntry {
    let entry = this.entries.get(rt.key);
    if (!entry) {
      entry = { client: null, runtime: rt, mutex: new AsyncMutex() };
      this.entries.set(rt.key, entry);
    }
    // Always refresh runtime so credential rotations take effect on next reconnect.
    entry.runtime = rt;
    return entry;
  }

  async run<T>(
    rt: MailboxRuntime,
    fn: (client: ImapFlow) => Promise<T>,
    options: { deadlineMs?: number } = {},
  ): Promise<T> {
    const entry = this.getEntry(rt);
    const deadlineMs = options.deadlineMs ?? this.deadlineMs;
    const seconds = Math.round(deadlineMs / 1000);
    let expired = false;
    // The connection this call is using, while it is using it.
    let inUse: ImapFlow | null = null;
    // True once this call has reached the front of the line.
    let started = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        expired = true;
        if (inUse) {
          // Still running: cut the connection so the stuck command fails, and
          // forget it so the next caller opens a new one.
          console.error(
            `email-tools: mailbox ${rt.key} did not finish within ${seconds}s; resetting its connection`,
          );
          if (entry.client === inUse) entry.client = null;
          closeNow(inUse);
          reject(
            new ActionTimeoutError(
              `Mailbox "${rt.key}" did not answer within ${seconds} seconds. ` +
                `Its connection was reset; try again.`,
            ),
          );
        } else if (started) {
          reject(
            new ActionTimeoutError(
              `Could not connect to mailbox "${rt.key}" within ${seconds} seconds. Try again.`,
            ),
          );
        } else {
          reject(
            new ActionTimeoutError(
              `Mailbox "${rt.key}" was still busy with earlier requests after ${seconds} seconds, ` +
                `so this request was not run. Try again.`,
            ),
          );
        }
      }, deadlineMs);
    });

    const attempt = async (): Promise<T> => {
      // The caller already gave up while this call waited in line: skip it
      // rather than do work nobody will see (and that the UI reported failed).
      if (expired) throw new ActionTimeoutError(`Mailbox "${rt.key}": request expired in the queue`);
      started = true;
      // Reconnect if the previous connection was dropped (timeout, network error, etc.).
      if (entry.client != null && !entry.client.usable) {
        await safeLogout(entry.client);
        entry.client = null;
      }
      if (entry.client == null) {
        const fresh = await this.open(entry.runtime);
        if (expired) {
          // Opening took the whole deadline; nobody is waiting for this connection.
          closeNow(fresh);
          throw new ActionTimeoutError(`Mailbox "${rt.key}": connection opened after the deadline`);
        }
        entry.client = fresh;
      }
      const client = entry.client;
      inUse = client;
      try {
        return await fn(client);
      } catch (err) {
        // Invalidate the connection only if it is no longer usable; semantic
        // IMAP errors (missing folder, bad UID, etc.) should not force a reconnect.
        // Compare against this call's own client: after a deadline reset the
        // entry may already hold the next caller's new connection.
        if (!client.usable && entry.client === client) {
          await safeLogout(client).catch(() => {});
          entry.client = null;
        }
        throw err;
      } finally {
        inUse = null;
      }
    };

    // The line is held only until the work finishes or the deadline passes,
    // whichever is first, so even work that never settles cannot hold up the
    // mailbox past its deadline.
    const queued = entry.mutex.run(() => {
      const running = attempt();
      // After a deadline nobody awaits `running` any more; its late rejection
      // (from the cut connection) is expected.
      running.catch(() => {});
      return Promise.race([running, deadline]);
    });
    // A call that expires while still in line rejects its caller at once (via
    // `deadline` below) and settles `queued` later, when its turn comes.
    queued.catch(() => {});

    try {
      return await Promise.race([queued, deadline]);
    } finally {
      clearTimeout(timer);
    }
  }

  async drop(key: string): Promise<void> {
    const entry = this.entries.get(key);
    this.entries.delete(key);
    if (entry?.client != null) {
      await safeLogout(entry.client).catch(() => {});
    }
  }

  async dropAll(): Promise<void> {
    await Promise.all(Array.from(this.entries.keys()).map((k) => this.drop(k)));
  }
}
