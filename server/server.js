import { createServer } from "node:http";
import { Server } from "socket.io";
import cookieParser from "cookie-parser";
import mongoose from "mongoose";
import { identify, redeem } from "./auth.js";
import { createApp } from "./app.js";
import { runJobs } from "./market.js";
const {
  APP_ORIGIN: origin,
  MONGODB_URI,
  JWT_SECRET,
  PORT = 4000,
} = process.env;
if (!origin || !MONGODB_URI || !(JWT_SECRET?.length >= 32))
  throw new Error("Set APP_ORIGIN, MONGODB_URI and a strong JWT_SECRET");
if (
  process.env.NODE_ENV === "production" &&
  !/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(origin)
)
  throw Error("Set one HTTPS APP_ORIGIN without trailing slash");
mongoose.connection.on("error", () => console.error("Database unavailable"));
try {
  await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
} catch {
  console.error("Database connection failed");
  process.exit(1);
}
const app = createApp(origin),
  server = createServer(app);
const io = new Server(server, {
  cors: { origin, credentials: true },
  allowRequest: (req, cb) => cb(null, req.headers.origin === origin),
});
io.engine.use(cookieParser());
io.use(async (socket, next) => {
  try {
    const user = await identify(
      socket.handshake.auth.ticket
        ? redeem(socket.handshake.auth.ticket)
        : socket.request.cookies.folio,
    );
    if (user) {
      socket.data.owner = String(user._id);
      socket.data.session = user.session;
      socket.data.expires = user.sessionExpires;
      return next();
    }
  } catch {
    /* Reject unavailable sessions. */
  }
  next(new Error("Unauthorized"));
});
io.on("connection", (socket) => {
  socket.join([socket.data.owner, socket.data.session]);
  const expiry = setTimeout(
    () => socket.disconnect(true),
    Math.max(0, socket.data.expires - Date.now()),
  );
  socket.on("disconnect", () => clearTimeout(expiry));
});
app.locals.disconnect = (room) => io.in(room).disconnectSockets(true);
app.locals.emit = (id, session, update) => {
  if (update) {
    if (session) io.to(session).emit("valuation", update);
  } else io.to(id).emit("refresh");
};
try {
  await runJobs(app.locals.emit);
} catch {
  console.error("Market startup failed");
  process.exit(1);
}
server.listen(Number(PORT), "0.0.0.0");
