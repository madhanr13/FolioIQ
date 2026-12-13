import mongoose from "mongoose";
import { empty } from "../shared/workspace.js";
const { Schema, model } = mongoose;
const owner = { type: Schema.Types.ObjectId, ref: "User", required: true };
export const User = model(
  "User",
  new Schema(
    {
      email: { type: String, required: true, unique: true, lowercase: true },
      password: { type: String, required: true },
      session: String,
      book: { type: Schema.Types.Mixed, required: true, default: empty },
      version: { type: Number, default: 0, min: 0 },
      privateImport: Boolean,
      marketOwner: { type: Boolean, unique: true, sparse: true },
    },
    { timestamps: true },
  ),
);
const cache = new Schema({
  owner,
  key: { type: String, required: true },
  data: Schema.Types.Mixed,
  updatedAt: { type: Date, expires: "7d" },
});
cache.index({ owner: 1, key: 1 }, { unique: true });
export const Quote = model("Quote", cache);
const snapshot = new Schema({
  owner,
  time: { type: Date, expires: "1825d" },
  total: Number,
  capital: Number,
  benchmark: Number,
});
snapshot.index({ owner: 1, time: 1 }, { unique: true });
export const Snapshot = model("Snapshot", snapshot);
export const Instrument = model(
  "Instrument",
  new Schema({
    key: { type: String, unique: true },
    instrument: { type: String, required: true },
    name: String,
    symbol: { type: String, index: true },
    exchange: String,
  }),
);
