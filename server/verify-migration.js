// Read-only. Compare the frozen source with a separately restored database.
import mongoose from "mongoose";
import { isDeepStrictEqual } from "node:util";
import { portfolio } from "../shared/ledger.js";
const local = process.env.MONGODB_URI;
const target = process.env.VERIFY_URI;
const clients = [];
async function connect(uri) {
  const client = new mongoose.mongo.MongoClient(uri, {
    serverSelectionTimeoutMS: 10000,
  });
  clients.push(client);
  await client.connect();
  return client.db();
}
try {
  if (!/^mongodb:\/\/(localhost|127\.0\.0\.1):\d+\//.test(local)) throw Error();
  const source = await connect(local);
  const compare = process.argv.includes("--compare");
  if (
    compare &&
    (!target || target === local || !target.startsWith("mongodb+srv://"))
  )
    throw Error();
  const destination = compare ? await connect(target) : null;
  const owner = await source.collection("users").findOne({ marketOwner: true });
  if (!owner || (await source.collection("users").countDocuments()) !== 1)
    throw Error();
  const now = Date.now();
  const replay = portfolio(owner.book.transactions, {}, now);
  for (const name of ["users", "snapshots", "instruments", "quotes"]) {
    const collection = source.collection(name);
    const count = await collection.countDocuments();
    console.log(name, count);
    if (!compare) continue;
    const restored = destination.collection(name);
    const total = await restored.countDocuments();
    // Quote TTL can expire during transfer. These marks are replaceable.
    if (name === "quotes") {
      console.log("Restored quote cache", total);
      continue;
    }
    if (total !== count) throw Error();
    const cursor = restored.find().sort({ _id: 1 });
    for await (const row of collection.find().sort({ _id: 1 })) {
      const copy = await cursor.next();
      if (!copy || !row._id.equals(copy._id) || !isDeepStrictEqual(row, copy))
        throw Error();
      if (
        name === "users" &&
        !isDeepStrictEqual(replay, portfolio(copy.book.transactions, {}, now))
      )
        throw Error();
    }
  }
  console.log(
    compare
      ? "Verified durable documents and portfolio replay"
      : "Source owner and ledger replay verified",
  );
} catch {
  console.error(
    "Verification failed. Check database access, owner designation and frozen source/target parity.",
  );
  process.exitCode = 1;
} finally {
  await Promise.all(clients.map((c) => c.close()));
}
