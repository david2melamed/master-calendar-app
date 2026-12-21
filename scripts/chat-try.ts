/** Try the chat parser with real AI (writes nothing to the calendar): npm run chat:try -- "dentist tue 3pm" */
import "dotenv/config";
import { parseChat } from "@/lib/chat/parse";

const msg = process.argv.slice(2).join(" ") || "dentist next tuesday at 3";
parseChat(msg, [], null).then((r) => {
  console.log(JSON.stringify(r, null, 2));
  process.exit(0);
});
