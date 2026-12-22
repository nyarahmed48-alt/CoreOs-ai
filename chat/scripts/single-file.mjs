// Folds the demo build into one HTML file that opens without a server.
import { readFileSync, writeFileSync } from "node:fs";

const read = (path) => readFileSync(`dist-demo${path}`, "utf8");
const icon = `data:image/svg+xml;base64,${Buffer.from(read("/icon.svg")).toString("base64")}`;
const html = read("/index.html")
  .replace(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/, (_, path) => `<style>${read(path)}</style>`)
  .replace(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/, (_, path) => `<script type="module">${read(path).replaceAll("</script", "<\\/script")}</script>`)
  .replace('href="/icon.svg"', () => `href="${icon}"`)
  .replace("<title>coreOs.ai</title>", "<title>coreOs.ai demo</title>");
if (/(src|href)="\/(assets|icon)/.test(html)) throw new Error("something was not folded in");
writeFileSync("coreos-ai-demo.html", html);
console.log(`coreos-ai-demo.html ${Math.round(html.length / 1024)} KB`);
