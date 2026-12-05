// Prints a ::add-mask:: line for every seeded value of the named products, so the runner hides them from the log.
// Prints only the product names and the count, never a value. Usage: node scripts/ci/export-masks.mjs <product>...
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const { collectSecrets } = await import(pathToFileURL(join(ROOT, "dist", "src", "fixtures", "harness-seed.js")).href);

const products = process.argv.slice(2);
if (products.length === 0) {
  console.error("export-masks: at least one product name is required");
  process.exitCode = 1;
} else {
  let count = 0;
  for (const product of products) {
    for (const secret of collectSecrets(ROOT, product)) {
      process.stdout.write(`::add-mask::${secret.value}\n`);
      count += 1;
    }
  }
  console.log(`export-masks: ${String(count)} value(s) masked for ${products.join(", ")}`);
}
