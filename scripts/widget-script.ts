/**
 * Prints the iPhone widget script with your app address and widget key filled in,
 * and copies it to the clipboard on a Mac. Run: npm run widget:script [-- https://your-app.vercel.app]
 * The key is derived from SESSION_SECRET in .env, which must match the one in Vercel.
 */
import "dotenv/config";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { widgetToken } from "@/lib/widget/token";

const appUrl = (process.argv[2] || process.env.WIDGET_APP_URL || "https://your-app.vercel.app").replace(/\/$/, "");
const script = readFileSync("scripts/widget/today-widget.js", "utf8")
  .replace('const APP_URL = "https://YOUR-APP.vercel.app";', `const APP_URL = "${appUrl}";`)
  .replace('const TOKEN = "PASTE-YOUR-WIDGET-TOKEN";', `const TOKEN = "${widgetToken()}";`);
try {
  execSync("pbcopy", { input: script });
  console.log(`Widget script for ${appUrl} copied to the clipboard (${script.length} characters). Paste it into Scriptable.`);
} catch {
  console.log(script);
}
