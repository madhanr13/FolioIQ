import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { User } from "./models.js";
const derive = (password, salt) =>
  promisify(scrypt)(password, salt, 64, {
    N: 131072,
    r: 8,
    p: 1,
    maxmem: 160 * 1024 * 1024,
  });
const credentials = z.object({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(12).max(128),
});
const cookie = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
};
export const registration = () =>
  process.env.NODE_ENV !== "production" && process.env.REGISTRATION === "true";
const scope = () =>
  process.env.NODE_ENV === "production" ? { marketOwner: true } : {};
const tickets = new Map();
export function socketTicket(req, res) {
  const ticket = nonce();
  tickets.set(ticket, req.cookies.folio);
  setTimeout(() => tickets.delete(ticket), 30000).unref();
  res.json({ ticket });
}
export function redeem(ticket) {
  const token = tickets.get(ticket);
  tickets.delete(ticket);
  return token;
}
export const nonce = () => randomBytes(32).toString("hex");
export async function hashPassword(password) {
  const salt = nonce();
  return salt + ":" + (await derive(password, salt)).toString("hex");
}
export async function verifyPassword(password, stored) {
  const [salt, hash] = stored?.split(":") || [nonce()];
  const candidate = await derive(password, salt);
  return !!hash && timingSafeEqual(candidate, Buffer.from(hash, "hex"));
}
export async function authenticate(req, res) {
  const { email, password } = credentials.parse(req.body);
  const register = req.path.endsWith("register");
  if (register && !registration())
    return res.status(403).json({ error: "Registration disabled" });
  const session = nonce();
  let user;
  if (register) {
    user = await User.create({
      email,
      password: await hashPassword(password),
      session,
    });
  } else {
    user = await User.findOne({ email, ...scope() }).select("password");
    if (!(await verifyPassword(password, user?.password)))
      return res.status(401).json({ error: "Invalid credentials" });
    await User.updateOne({ _id: user.id, ...scope() }, { session });
    req.app.locals.disconnect?.(user.id);
  }
  const token = jwt.sign({ sub: user.id, session }, process.env.JWT_SECRET, {
    expiresIn: "12h",
  });
  res.cookie("folio", token, { ...cookie, maxAge: 43200000 }).json({ email });
}
export async function identify(token) {
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ["HS256"],
    });
  } catch {
    return null;
  }
  const user = await User.findOne({
    ...scope(),
    _id: payload.sub,
    session: payload.session,
  })
    .select("-password")
    .lean();
  if (user) user.sessionExpires = payload.exp * 1000;
  return user;
}
export async function protect(req, res, next) {
  req.user = await identify(req.cookies.folio);
  if (!req.user) return res.status(401).json({ error: "Sign in required" });
  next();
}
export async function logout(req, res) {
  await User.updateOne(
    { _id: req.user._id, session: req.user.session },
    { $unset: { session: 1 } },
  );
  res.clearCookie("folio", cookie).json({ ok: true });
  req.app.locals.disconnect?.(req.user.session);
}
