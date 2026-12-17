// Saved jobs, kept as a JSON array of job ids in one file on disk.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_SAVED_FILE = fileURLToPath(new URL("../data/saved.json", import.meta.url));

/**
 * A store of saved job ids backed by a JSON file.
 * Writes go one at a time, so two quick saves cannot overwrite each other.
 */
export function createSavedStore(file = DEFAULT_SAVED_FILE) {
  let queue = Promise.resolve();

  /** Run `change(ids)` on the current ids and write the result, in turn with other writes. */
  function update(change) {
    const result = queue.then(async () => {
      const ids = await read();
      const { ids: next, changed } = change(ids);
      if (changed) await write(next);
      return changed;
    });
    queue = result.catch(() => {}); // one failed write must not block the next
    return result;
  }

  async function read() {
    try {
      const ids = JSON.parse(await readFile(file, "utf8"));
      return Array.isArray(ids) ? ids : [];
    } catch (err) {
      if (err.code === "ENOENT") return []; // nothing saved yet
      throw err;
    }
  }

  async function write(ids) {
    await mkdir(dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    await writeFile(tmp, JSON.stringify(ids, null, 2));
    await rename(tmp, file); // a crash mid-write leaves the old file whole
  }

  return {
    /** The saved job ids, oldest first. */
    list: () => queue.then(read),
    /** Save a job id. Returns false if it was already saved. */
    add: (id) => update((ids) => (ids.includes(id) ? { ids, changed: false } : { ids: [...ids, id], changed: true })),
    /** Remove a job id. Returns false if it was not saved. */
    remove: (id) => update((ids) => ({ ids: ids.filter((x) => x !== id), changed: ids.includes(id) })),
  };
}
