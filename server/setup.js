import { readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
const key = () => randomBytes(32).toString("hex");
const template = readFileSync(".env.example", "utf8");
writeFileSync(".env", template.replace("JWT_SECRET=", "JWT_SECRET=" + key()), {
  flag: "wx",
  mode: 0o600,
});
