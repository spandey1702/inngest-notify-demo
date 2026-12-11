// Repro: the inngest package README shows inngest.send("name", { data }).
// Start the dev server (npm run inngest), then: npx tsx repros/readme-send.ts
// and: npx tsc --noEmit repros/readme-send.ts --module nodenext --moduleResolution nodenext --skipLibCheck
import { Inngest } from "inngest";

const inngest = new Inngest({ id: "repro-readme-send", isDev: true });

// Copied from node_modules/inngest/README.md, "Sending events to trigger functions"
// @ts-ignore -- remove this line to see the type error
const res = await inngest.send("app/user.signup", {
  data: { email: "text@example.com", user_id: "12345" },
});
console.log("send resolved:", res);
