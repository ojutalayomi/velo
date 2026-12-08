/**
 * Starts a real `mongod` of its own, on a random localhost port, with a temp data directory that is
 * deleted when it stops. For tests and simulations that need a real database without touching
 * `.env.local`, Atlas or any database already on the machine. Development tooling only: nothing in
 * the app imports this.
 *
 * Needs a `mongod` binary: on PATH, or point `MONGOD_PATH` at it.
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { MongoClient } from "mongodb";

export const MONGOD = process.env.MONGOD_PATH || "mongod";

/** True when the `mongod` binary can be run. */
export const canRunMongod = () =>
  spawnSync(MONGOD, ["--version"], { stdio: "ignore", timeout: 10_000 }).status === 0;

export type ThrowawayMongod = {
  /** Connected to the new server. `stop` closes it. */
  client: MongoClient;
  /** `mongodb://127.0.0.1:<port>`, without a database name. */
  url: string;
  /** Closes the client, stops `mongod` and removes its data directory. */
  stop: () => Promise<void>;
};

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function startThrowawayMongod(prefix = "velo-mongo-"): Promise<ThrowawayMongod> {
  const dbPath = mkdtempSync(join(tmpdir(), prefix));
  const port = await freePort();
  const child: ChildProcess = spawn(
    MONGOD,
    [
      "--dbpath", dbPath,
      "--port", String(port),
      "--bind_ip", "127.0.0.1",
      "--nounixsocket",
      "--wiredTigerCacheSizeGB", "0.25",
    ],
    { stdio: "ignore" }
  );
  let exitCode: number | null | undefined;
  child.once("exit", (code) => {
    exitCode = code;
  });
  // Last resort if the process is killed before `stop` runs.
  const killOnExit = () => child.kill("SIGKILL");
  process.once("exit", killOnExit);

  const stop = async (client?: MongoClient) => {
    await client?.close().catch(() => undefined);
    if (exitCode === undefined) {
      const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
      child.kill("SIGTERM");
      // Clear the give-up timer once mongod has exited: a pending one keeps the process alive.
      let giveUp: NodeJS.Timeout | undefined;
      const timedOut = new Promise<void>((resolve) => {
        giveUp = setTimeout(resolve, 10_000);
      });
      await Promise.race([exited, timedOut]);
      clearTimeout(giveUp);
      if (exitCode === undefined) child.kill("SIGKILL");
    }
    process.off("exit", killOnExit);
    rmSync(dbPath, { recursive: true, force: true });
  };

  const url = `mongodb://127.0.0.1:${port}`;
  const deadline = Date.now() + 30_000;
  for (;;) {
    if (exitCode !== undefined) {
      await stop();
      throw new Error(`mongod exited during startup with code ${exitCode}`);
    }
    try {
      const client = await MongoClient.connect(url, { serverSelectionTimeoutMS: 500 });
      return { client, url, stop: () => stop(client) };
    } catch (error) {
      if (Date.now() > deadline) {
        await stop();
        throw error;
      }
      await sleep(200);
    }
  }
}
