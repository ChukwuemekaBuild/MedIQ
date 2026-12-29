import { Hono } from "hono";
import { cors } from "hono/cors";

const app = new Hono();

app.use(
  "/*",
  cors({
    origin: (origin) => {
      if (!origin) return "https://chukwuemekabuild.github.io";
      const norm = origin.replace(/\/+$/, "");
      if (
        norm === "https://chukwuemekabuild.github.io" ||
        norm.includes("localhost") ||
        norm.includes("127.0.0.1") ||
        /\.run\.app$/i.test(norm)
      ) {
        return origin;
      }
      return "https://chukwuemekabuild.github.io";
    },
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "X-Mediq-User"],
    credentials: true,
  })
);

app.get("/api/health", (c) => {
  return c.json({
    status: "ok",
    app: "MEDIQ Intelligent Learning Platform (Cloudflare Worker)",
    time: new Date().toISOString(),
  });
});

app.all("/api/*", (c) => {
  return c.json(
    {
      success: false,
      error: "API endpoint handled by Cloudflare Worker router or currently routing via Express bridge.",
    },
    404
  );
});

export default {
  fetch: app.fetch,
};
