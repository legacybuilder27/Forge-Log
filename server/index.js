import app from "./app.js";
import { ensureDbReady } from "./db.js";

const port = Number(process.env.PORT || 8080);

await ensureDbReady();

app.listen(port, "0.0.0.0", () => {
  console.log(`Lincoln Log listening on http://0.0.0.0:${port}`);
});
