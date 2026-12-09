import path from "node:path";
import { fileURLToPath } from "node:url";
import { JakdojadeClient } from "../lib/jakdojade.mjs";
import { StopIndex } from "../lib/stops.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(path.resolve(__dirname, ".."), "data");
const log = console;

const client = new JakdojadeClient({ dataDir, log, maxConcurrency: 1 });
const index = new StopIndex(client, {
  dataDir,
  log,
  onProgress(progress) {
    if (progress.total) {
      process.stdout.write(`\rPobrano ${progress.done}/${progress.total} linii…`);
    }
  },
});

console.log("Buduję indeks przystanków Wrocławia (MPK + wybrane linie UM).");
console.log("To może potrwać kilka minut. Nie uruchamiaj tego zbyt często — Jakdojade ma limity.");
console.log("");

try {
  await index.refresh();
  process.stdout.write("\n");
  console.log(`Gotowe: ${index.stops.length} przystanków zapisanych w data/stops.json`);
} catch (error) {
  process.stdout.write("\n");
  console.error(`Błąd: ${error.message}`);
  if (error.retryAfter) {
    console.error(`API prosi o przerwę — odczekaj około ${Math.ceil(error.retryAfter / 60)} min.`);
  }
  process.exitCode = 1;
}