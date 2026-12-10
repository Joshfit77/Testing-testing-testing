/** Writes docs/biblical-ai/FRAMEWORK.md from src/lib/biblical-ai/framework.ts. No API call. */
import { writeFileSync } from "node:fs";
import { frameworkMarkdown } from "@/lib/biblical-ai/framework";

writeFileSync("docs/biblical-ai/FRAMEWORK.md", frameworkMarkdown());
console.log("Wrote docs/biblical-ai/FRAMEWORK.md");
