import { readFileSync, writeFileSync, existsSync } from "node:fs";
import mongoose from "mongoose";
import Papa from "papaparse";
import { User } from "./models.js";
import { verifyPassword, hashPassword, nonce } from "./auth.js";
import { apply } from "../shared/workspace.js";
import { portfolio } from "../shared/ledger.js";
import { z } from "zod";
const read = (path) => readFileSync("private/" + path, "utf8");
async function run() {
  const parsed = Papa.parse(read("history.csv"), {
    header: true,
    skipEmptyLines: true,
  });
  if (parsed.errors.length) throw Error("Invalid private CSV");
  const statement = JSON.parse(read("statement.json"));
  const reported = z.number().finite().parse(statement.reported);
  if (statement.cashCheckpoint) {
    const { sequence, before } = z
      .object({
        sequence: z.number().int().positive().max(parsed.data.length),
        before: z.number().nonnegative(),
      })
      .parse(statement.cashCheckpoint);
    parsed.data[sequence - 1].cashBefore = before;
  }
  const create =
    process.argv.includes("--create") && (await User.countDocuments()) === 0;
  if (create && !existsSync("private/owner.json")) {
    writeFileSync(
      "private/owner.json",
      JSON.stringify(
        { email: "owner@folioiq.local", password: nonce().slice(0, 28) },
        null,
        2,
      ),
      { flag: "wx", mode: 0o600 },
    );
  }
  const { email, password } = z
    .object({ email: z.email(), password: z.string().min(12).max(128) })
    .parse(JSON.parse(read("owner.json")));
  let user = await User.findOne({ email });
  if (!user && create)
    user = await User.create({ email, password: await hashPassword(password) });
  if (!user || !(await verifyPassword(password, user.password)))
    throw Error("Owner credentials rejected");
  if (user.privateImport) {
    console.info("Already imported. No changes.");
    return;
  }
  if (user.book.transactions.length || user.book.reported != null)
    throw Error("Refusing to merge into a nonempty ledger");
  const book = apply(user.book, {
    collection: "transactions",
    values: parsed.data,
  });
  book.reported = reported;
  const p = portfolio(book.transactions);
  const result = await User.updateOne(
    { _id: user.id, version: user.version, privateImport: { $ne: true } },
    {
      $set: { book, privateImport: true, marketOwner: true },
      $inc: { version: 1 },
    },
  );
  if (!result.modifiedCount) throw Error("Concurrent modification");
  console.info(
    `Imported ${p.ledger.length} records, ${p.holdings.length} open and ${p.completed.length} closed positions.`,
  );
}
try {
  await mongoose.connect(process.env.MONGODB_URI);
  await User.init();
  await run();
} catch (e) {
  console.error(
    "Private import failed:",
    e.constructor === Error
      ? e.message
      : "Check database, credentials and input files.",
  );
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
